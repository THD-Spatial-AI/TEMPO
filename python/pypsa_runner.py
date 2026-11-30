#!/usr/bin/env python3
"""
PyPSA Model Runner
------------------
Translates TEMPO's internal model format into a pypsa.Network (via
pypsa_translate), solves it with HiGHS (linopy backend), and extracts results
into the frozen TEMPO result contract:

    model_name, solver, success, termination_condition, objective,
    capacities {loc::tech}, generation {loc::tech::carrier},
    dispatch {tech: [hourly]}, timestamps, transmission_flow
    {a::b: {from, to, timeseries}}, demand_timeseries,
    costs_by_tech, costs_by_location, tech_metadata, tech_parents

Entry point:
    run_model(model_data: dict, work_dir: str, log_fn: callable | None) -> dict
"""

from __future__ import annotations

import logging
import threading

import engine_diagnostics as diag
import pypsa_translate as translate
from engine_common import highs_solver_options, result_units
from engine_scenario import apply_scenario

_thread_local = threading.local()


def log(msg: str) -> None:
    fn = getattr(_thread_local, "log_fn", None)
    if fn is not None:
        fn(f"[PYPSA] {msg}")
    else:
        print(f"[PYPSA] {msg}", flush=True)


class _LogFnHandler(logging.Handler):
    """Forwards pypsa/linopy log records to the job's log callback."""

    def emit(self, record):
        try:
            log(record.getMessage())
        except Exception:
            pass


# ---------------------------------------------------------------------------
# Result extraction
# ---------------------------------------------------------------------------

def _tech_metadata(technologies):
    tech_meta = {}
    for tdef in technologies or []:
        tn = tdef.get('id') or tdef.get('name', '')
        if not tn:
            continue
        ess = tdef.get('essentials') or {}
        parent = ess.get('parent') or tdef.get('parent', '')
        carrier_out = ess.get('carrier_out') or ess.get('carrier', '')
        if isinstance(carrier_out, list):
            carrier_out = carrier_out[0] if carrier_out else ''
        meta = {
            'parent':       str(parent).strip(),
            'carrier_out':  str(carrier_out).strip().lower(),
            'display_name': str(ess.get('name') or tdef.get('name', tn)),
            'color':        str(ess.get('color') or tdef.get('color', '')),
        }
        tech_meta[tn] = meta
        cid = translate.contract_id(tdef.get('name') or tn)
        if cid not in tech_meta:
            tech_meta[cid] = meta
    return tech_meta


def _split_component_name(name, loc_map=None, tech_map=None):
    """'loc::tech' or 'loc::tech:remote' → (loc, tech), ids mapped to the Calliope
    contract ids (tech suffixes '@export'/'@hub' kept). None for other shapes."""
    parts = str(name).split('::')
    if len(parts) != 2:
        return None
    loc_map, tech_map = loc_map or {}, tech_map or {}
    loc, tech = parts
    tech, sep, remote = tech.partition(':')
    base, at, suffix = tech.partition('@')
    tech = tech_map.get(base, base) + at + suffix
    if sep:
        tech += ':' + loc_map.get(remote, remote)
    return loc_map.get(loc, loc), tech


def _extract_results(n, spec, technologies, model_name, solver, termination, locations=None):
    results = {
        'model_name': model_name,
        'solver': solver,
        'success': termination == 'optimal',
        'termination_condition': termination,
    }

    loc_map, tech_map = translate.contract_id_maps(locations, technologies)
    tech_meta = _tech_metadata(technologies)
    if tech_meta:
        results['tech_metadata'] = tech_meta
        results['tech_parents'] = {k: v['parent'] for k, v in tech_meta.items()}

    parent_by_tid = {}
    for tdef in technologies or []:
        tn = tdef.get('id') or tdef.get('name', '')
        if tn:
            parent_by_tid[translate.contract_id(tdef.get('name') or tn)] = \
                str((tdef.get('essentials') or {}).get('parent') or '').lower()

    def _bus_carrier(bus):
        try:
            return str(n.buses.loc[bus, 'carrier'])
        except Exception:
            return 'electricity'

    def _r3(vals):
        return [round(float(v), 3) for v in vals]

    timestamps = [str(t) for t in n.snapshots]
    results['timestamps'] = timestamps

    # Power → energy per timestep (Calliope reports flows per timestep); weight 1 when hourly
    weights = n.snapshot_weightings.generators

    def _E(series):
        return series * weights

    capacities = {}
    storage_capacities = {}
    generation = {}
    consumption = {}   # demand techs (loads and optional sinks): energy consumed, positive
    dispatch = {}
    costs_by_tech = {}
    costs_by_location = {}

    def _add_cost(loc, tid, value):
        v = float(value)
        if v != v:  # nan
            return
        costs_by_tech[tid] = costs_by_tech.get(tid, 0.0) + v
        costs_by_location.setdefault(loc, {})
        costs_by_location[loc][tid] = costs_by_location[loc].get(tid, 0.0) + v

    def _add_dispatch(tid, series):
        vals = series.fillna(0.0).astype(float)
        prev = dispatch.get(tid)
        dispatch[tid] = (vals if prev is None else prev + vals)

    # ── Generators (supply + ensure_feasibility slack) ───────────────────────
    slack_cost = 0.0     # unmet_demand / unused_supply bigM cost — not system cost
    unmet_by_loc = {}    # contract loc id -> unmet series
    for name in n.generators.index:
        row = n.generators.loc[name]
        p = _E(n.generators_t.p[name]) if name in n.generators_t.p.columns else None
        if str(row.get('carrier', '')) in ('unmet_demand', 'unused_supply'):
            if p is not None:
                p = p.fillna(0.0).astype(float)
                slack_cost += float((p * float(row.get('marginal_cost', 0.0))).sum())
                if row['carrier'] == 'unmet_demand':
                    loc = str(row['bus']).split('::')[0]
                    loc = loc_map.get(loc, loc)
                    prev = unmet_by_loc.get(loc)
                    unmet_by_loc[loc] = p.clip(lower=0.0) if prev is None else prev + p.clip(lower=0.0)
            continue
        split = _split_component_name(name, loc_map, tech_map)
        if split is None:
            continue
        loc, tid = split
        if tid.endswith('@export'):
            # export sale sink: its (negative) cost is the exporting tech's revenue
            if p is not None:
                mc = (n.generators_t.marginal_cost[name] if name in n.generators_t.marginal_cost.columns
                      else float(row.get('marginal_cost', 0.0)))
                _add_cost(loc, tid[:-len('@export')], float((p.fillna(0.0) * mc).sum()))
            continue
        p_nom = float(row.get('p_nom_opt', row.get('p_nom', 0.0)))
        capacities[f"{loc}::{tid}"] = p_nom
        cost = float(row.get('capital_cost', 0.0)) * p_nom
        if p is not None:
            # an optional sink (export, curtailment) is a generator running at p <= 0
            flows = consumption if parent_by_tid.get(tid) == 'demand' else generation
            total = float(p.fillna(0.0).sum())
            flows[f"{loc}::{tid}::{_bus_carrier(row['bus'])}"] = \
                round(abs(total) if flows is consumption else total, 3)
            _add_dispatch(tid, p)
            cost += float(row.get('marginal_cost', 0.0)) * total
        _add_cost(loc, tid, cost)

    # ── Stores + their charge/discharge links (storage techs) ───────────────
    storage_link_names = set()
    for name in n.stores.index:
        split = _split_component_name(name, loc_map, tech_map)
        if split is None:
            continue
        loc, tid = split
        row = n.stores.loc[name]
        cost = float(row.get('capital_cost', 0.0)) * float(row.get('e_nom_opt', 0.0))
        storage_capacities[f"{loc}::{tid}"] = float(row.get('e_nom_opt', 0.0))

        discharge_name = f"{name}::discharge"
        charge_name = f"{name}::charge"
        storage_link_names.update((discharge_name, charge_name))
        if discharge_name in n.links.index:
            lrow = n.links.loc[discharge_name]
            p_nom = float(lrow.get('p_nom_opt', 0.0))
            # discharge link p_nom is store-side input; energy_cap is output side
            capacities[f"{loc}::{tid}"] = p_nom * float(lrow.get('efficiency', 1.0))
            cost += float(lrow.get('capital_cost', 0.0)) * p_nom
            if discharge_name in n.links_t.p1.columns:
                out = -_E(n.links_t.p1[discharge_name])  # p1 < 0 = injection into main bus
                generation[f"{loc}::{tid}::{_bus_carrier(lrow['bus1'])}"] = \
                    round(float(out.fillna(0.0).sum()), 3)
                _add_dispatch(tid, out)
                cost += float(lrow.get('marginal_cost', 0.0)) * \
                    float(_E(n.links_t.p0[discharge_name]).fillna(0.0).sum())
        _add_cost(loc, tid, cost)

    # ── Remaining links: transmission (loc::tech:remote) + conversion ───────
    tx_delivered = {}  # (from, to, tid) -> delivered series at 'to'
    for name in n.links.index:
        if name in storage_link_names:
            continue
        split = _split_component_name(name, loc_map, tech_map)
        if split is None:
            continue
        loc, tid_full = split
        if tid_full.endswith('@hub'):
            continue   # zero-cost link from an export hub back to the main bus
        row = n.links.loc[name]
        p_nom = float(row.get('p_nom_opt', row.get('p_nom', 0.0)))
        cost = float(row.get('capital_cost', 0.0)) * p_nom
        if name in n.links_t.p0.columns:
            cost += float(row.get('marginal_cost', 0.0)) * \
                float(_E(n.links_t.p0[name]).fillna(0.0).sum())

        if ':' in tid_full:  # transmission 'tech:remote'
            tid, remote = tid_full.split(':', 1)
            capacities[f"{loc}::{tid_full}"] = p_nom
            _add_cost(loc, tid, cost)
            if name in n.links_t.p1.columns:
                delivered = (-_E(n.links_t.p1[name])).fillna(0.0)
                tx_delivered[(loc, remote, tid)] = delivered
                generation[f"{remote}::{tid}:{loc}::{_bus_carrier(row['bus1'])}"] = \
                    round(float(delivered.sum()), 3)
        else:  # conversion
            tid = tid_full
            eff = float(row.get('efficiency', 1.0))
            capacities[f"{loc}::{tid}"] = p_nom * eff  # output-side cap
            _add_cost(loc, tid, cost)
            if name in n.links_t.p1.columns:
                out = (-_E(n.links_t.p1[name])).fillna(0.0)
                generation[f"{loc}::{tid}::{_bus_carrier(row['bus1'])}"] = \
                    round(float(out.sum()), 3)
                _add_dispatch(tid, out)
            # secondary outputs of a multi-carrier (conversion_plus) link
            for k in range(2, 10):
                bus_k = row.get(f'bus{k}') if f'bus{k}' in n.links.columns else None
                if not bus_k:
                    break
                try:
                    out_k = (-_E(n.links_t[f'p{k}'][name])).fillna(0.0)
                except KeyError:
                    continue
                if float(row.get(f'efficiency{k}', 0.0)) > 0:
                    generation[f"{loc}::{tid}::{_bus_carrier(bus_k)}"] = round(float(out_k.sum()), 3)

    # ── Transmission flow: net per sorted node pair ──────────────────────────
    tx_flow = {}
    pairs = {tuple(sorted((a, b))) for (a, b, _t) in tx_delivered}
    for a, b in sorted(pairs):
        net = None
        for (src, dst, _tid), series in tx_delivered.items():
            if {src, dst} != {a, b}:
                continue
            signed = series if dst == b else -series
            net = signed if net is None else net + signed
        if net is not None and float(net.abs().max()) >= 1e-6:
            tx_flow[f"{a}::{b}"] = {'from': a, 'to': b, 'timeseries': _r3(net)}
    if tx_flow:
        results['transmission_flow'] = tx_flow

    # ── Demand timeseries: total load served ─────────────────────────────────
    if len(n.loads.index) > 0:
        p = n.loads_t.p if not n.loads_t.p.empty else n.loads_t.p_set
        results['demand_timeseries'] = _r3(_E(p.abs().sum(axis=1)))
        for name in p.columns:
            split = _split_component_name(name, loc_map, tech_map)
            if split is not None:
                consumption[f"{split[0]}::{split[1]}::{_bus_carrier(n.loads.loc[name, 'bus'])}"] = \
                    round(float(_E(p[name].abs()).sum()), 3)

    # ── Objective + unmet demand, as the Calliope runner reports them ───────
    # Contract objective = system cost; the unmet x bigM penalty is reported apart.
    try:
        results['objective'] = float(n.objective) - slack_cost
    except Exception as e:
        log(f"  Could not extract objective: {e}")
    unmet_total = sum(float(s.sum()) for s in unmet_by_loc.values())
    if unmet_total > 1e-6:
        by_loc = {k: round(float(s.sum()), 3) for k, s in unmet_by_loc.items()}
        results['unmet_demand_timeseries'] = _r3(sum(unmet_by_loc.values()))
        results['unmet_demand_by_location'] = {k: v for k, v in by_loc.items() if v > 1e-3}
        results['total_unmet_demand_mwh'] = round(unmet_total, 3)
        log(f"  WARNING: unmet demand {unmet_total:.3f} across {len(results['unmet_demand_by_location'])} "
            f"location(s): {results['unmet_demand_by_location']} — solver objective "
            f"{float(n.objective)} includes its bigM penalty")

    results['capacities'] = {k: (0.0 if (v != v or v == 0) else v) for k, v in capacities.items()}
    results['storage_capacities'] = storage_capacities
    results['generation'] = generation
    results['consumption'] = consumption
    results['units'] = result_units(weights.values)
    results['dispatch'] = {
        tid: _r3(series) for tid, series in dispatch.items()
        if parent_by_tid.get(tid, '') not in ('demand', 'transmission')
        and float(series.sum()) > 0
    }
    # revenues (exports, markets) are negative costs and part of the objective
    results['costs_by_tech'] = {k: v for k, v in costs_by_tech.items() if v != 0}
    results['costs_by_location'] = costs_by_location

    log(f"Objective value: {results.get('objective', 'N/A')}")
    return results


# ---------------------------------------------------------------------------
# Main entry point (same contract as calliope_runner.run_model)
# ---------------------------------------------------------------------------

def _tie_links(spec):
    """extra_functionality for the Calliope constraints PyPSA has no component for:
    spec['link_ties'] (p_nom[a] == ratio * p_nom[b]), spec['systemwide'] (a tech's total output
    capacity within [min, max]) and spec['storage_ratios'] (energy_cap per storage_cap)."""
    ties = spec.get('link_ties') or []
    systemwide = spec.get('systemwide') or []
    ratios = spec.get('storage_ratios') or []

    def _var(m, component, name, attr='p_nom'):
        key = f'{component}-{attr}'
        if key not in m.variables:
            return None
        var = m[key]
        dim = var.dims[0]
        return var.sel({dim: name}) if name in set(var.coords[dim].values) else None

    def _apply(n, snapshots):
        m = n.model
        for i, tie in enumerate(ties):
            a, b = _var(m, 'Link', tie['a']), _var(m, 'Link', tie['b'])
            if a is not None and b is not None:
                m.add_constraints(a - tie['ratio'] * b == 0, name=f"tempo_link_tie_{i}")
        for i, sw in enumerate(systemwide):
            terms = [(coef, _var(m, comp, name)) for comp, name, coef in sw['terms']]
            terms = [(c, v) for c, v in terms if v is not None]
            if not terms:
                continue
            expr = sum(c * v for c, v in terms)
            if sw.get('max') is not None:
                m.add_constraints(expr <= sw['max'], name=f"tempo_systemwide_max_{i}")
            if sw.get('min') is not None:
                m.add_constraints(expr >= sw['min'], name=f"tempo_systemwide_min_{i}")
        for i, r in enumerate(ratios):
            p, e = _var(m, 'Link', r['link']), _var(m, 'Store', r['store'], 'e_nom')
            if p is None or e is None:
                continue
            if r.get('max') is not None:
                m.add_constraints(r['coef'] * p - r['max'] * e <= 0, name=f"tempo_storage_ratio_max_{i}")
            if r.get('min') is not None:
                m.add_constraints(r['coef'] * p - r['min'] * e >= 0, name=f"tempo_storage_ratio_min_{i}")

    return _apply


def run_model(model_data: dict, work_dir: str, log_fn=None) -> dict:
    _thread_local.log_fn = log_fn

    # PyPSA has no native overrides: resolve the scenario / override names to a concrete model.
    model_data = apply_scenario(model_data, log)
    model_name = model_data.get('name', 'Model')
    model_config = model_data.get('modelConfig') or {}

    # Pre-run assessment: blocking problems raise a readable ModelValidationError; what this
    # translation cannot carry over is logged and returned with the results.
    assessment = diag.raise_if_blocked(model_data, 'pypsa')
    for line in diag.assessment_lines(assessment):
        log(f"  {line}")

    requested_solver = model_data.get('solver') or 'highs'
    if requested_solver != 'highs':
        log(f"  Solver '{requested_solver}' mapped to 'highs' (PyPSA engine uses HiGHS via linopy)")
    solver = 'highs'
    solver_options = highs_solver_options(model_config.get('solverOptions'))
    if solver_options.get('log_file'):
        solver_options['output_flag'] = True   # HiGHS writes no log file with output off
    log("  HiGHS options: " + ', '.join(f'{k}={v}' for k, v in solver_options.items()))

    log(f"Translating '{model_name}' to PyPSA…")
    spec, report = translate.translate_model(model_data)
    for line in report:
        log(f"  [translate] {line}")
    # Every 0.6 key the translation does not carry is a limitation of this run (never silent)
    dropped = diag.dropped_parameter_issues('PyPSA', translate.untranslated_keys(model_data))
    for issue in dropped:
        log(f"  [limitation] {issue['message']} ({', '.join(issue.get('items') or [])})")
    log(f"  {len(spec['buses'])} buses, {len(spec['generators'])} generators, "
        f"{len(spec['loads'])} loads, {len(spec['stores'])} stores, "
        f"{len(spec['links'])} links, {len(spec['snapshots'])} snapshots")

    n = translate.build_network(spec)
    if spec['meta'].get('time_resolution'):
        log(f"  Time resolution: resample to {spec['meta']['time_resolution']} ({len(n.snapshots)} timesteps)")

    handler = _LogFnHandler()
    loggers = [logging.getLogger(name) for name in ('pypsa', 'linopy')]
    for lg in loggers:
        lg.addHandler(handler)
    try:
        log(f"Solving with {solver}…")
        status, condition = 'ok', 'optimal'
        # io_api='direct' hands the model to highspy in memory. The default LP-file path writes
        # constraint right-hand sides with 12 significant digits, so a tie between two fixed
        # capacities (existing storage, charge == eff x discharge) misses by ~1e-6 at 1e6 kW
        # and HiGHS declares the model infeasible.
        res = n.optimize(solver_name=solver, solver_options=solver_options, io_api='direct',
                         extra_functionality=_tie_links(spec))
        if isinstance(res, tuple) and len(res) == 2:
            status, condition = str(res[0]), str(res[1])
    except Exception as exc:
        info = diag.explain_exception('pypsa', exc, model_data)
        if info is None:
            raise
        return diag.failure_result('pypsa', model_name, solver, info['termination'], model_data,
                                   report + diag.assessment_lines(assessment), info['detail'], info['kind'])
    finally:
        for lg in loggers:
            lg.removeHandler(handler)

    termination = 'optimal' if (status == 'ok' and condition in ('optimal', 'ok')) \
        else (condition or status or 'unknown')
    log(f"Solver finished: status={status}, condition={condition}")

    if termination != 'optimal':
        return diag.failure_result('pypsa', model_name, solver, termination, model_data,
                                   report + diag.assessment_lines(assessment))

    results = _extract_results(
        n, spec, model_data.get('technologies') or [],
        model_name, solver, termination, locations=model_data.get('locations') or [])
    results['translation_report'] = (report + diag.assessment_lines(assessment)
                                     + [f"[limitation] {i['message']}" for i in dropped])
    results['limitations'] = diag.limitations(assessment) + dropped
    results['issues'] = diag.run_issues(assessment)
    results['fidelity'] = 'reduced' if dropped else assessment['fidelity']
    return results
