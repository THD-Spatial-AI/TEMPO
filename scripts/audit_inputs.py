#!/usr/bin/env python3
"""
Build-only input audit: Calliope 0.6.8 vs Calliope 0.7 and PyPSA (release gate, RQ1 section D1).

Builds the payload through calliope_runner and calliope07_runner, stops before the solve, and
compares every 0.6.8 model input per location-tech (capacity bounds, storage bounds and ratios,
efficiencies, lifetimes, costs and annuities, resource series including the force_resource
variant and time resampling, systemwide caps, reserve margin) with what the 0.7 model inputs
hold. It then compares the same 0.6.8 inputs with the PyPSA spec pypsa_runner builds, including
the constraints added at solve time (link ties, systemwide caps, storage ratios). Any difference
is a translation gap; pass = 0 differences on both.

    python scripts/audit_inputs.py --auto PAYLOAD.json [PAYLOAD2.json ...]
    python scripts/audit_inputs.py --python06 <calliope-venv python> --python07 <calliope07-venv python> PAYLOAD.json

Not compared: group constraints and ramping (reported as limitations when not translated).
"""
import argparse
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent


def _dump(engine, payload, out):
    """(in the engine venv) build through the runner, save the inputs as NetCDF, stop."""
    sys.path.insert(0, str(REPO / 'python'))
    import calliope
    m = json.loads(Path(payload).read_text(encoding='utf-8'))
    (m.get('modelConfig') or {}).get('solverOptions', {}).pop('logFile', None)

    class Stop(Exception):
        pass

    def save(ds):
        ds = ds.copy()
        for k in list(ds.data_vars):
            if ds[k].dtype == object:
                try:
                    ds[k] = ds[k].astype(float)
                except (TypeError, ValueError):
                    ds = ds.drop_vars(k)
        ds.attrs = {}
        for k in ds.variables:
            ds[k].attrs = {}
        for c in ds.coords:
            if ds[c].dtype == object:
                ds[c] = ds[c].astype(str)
        ds.to_netcdf(out)
        raise Stop()

    if engine == '06':
        import calliope_runner as runner
        calliope.Model.run = lambda self, *a, **k: save(self._model_data)
    else:
        import calliope07_runner as runner
        calliope.Model.build = lambda self, *a, **k: save(self.inputs)
    try:
        runner.run_model(m, tempfile.mkdtemp(), lambda _: None)
    except Stop:
        return
    raise SystemExit(f'{engine}: the model was never built')


def compare(path06, path07):
    """(in the 0.7 venv, needs xarray) → (location-techs compared, [difference lines])."""
    import numpy as np
    import xarray as xr
    a = xr.open_dataset(path06)
    b = xr.open_dataset(path07)
    INF = float('inf')
    diffs = []

    def lt_split(lt):
        loc, rest = str(lt).split('::', 1)
        tech, _, remote = rest.partition(':')
        return loc, tech, remote or None

    techs07 = set(map(str, b.techs.values))

    def tech07(loc, tech, remote):
        if remote is None:
            return tech
        for cand in (f'{tech}_{loc}_{remote}', f'{tech}_{remote}_{loc}'):
            if cand in techs07:
                return cand
        return None

    def v07(name, node, tech, ts=None):
        if name not in b:
            return None
        da = b[name]
        sel = {}
        if 'nodes' in da.dims:
            if node not in da.nodes.values:
                return None
            sel['nodes'] = node
        if 'techs' in da.dims:
            if tech not in da.techs.values:
                return None
            sel['techs'] = tech
        if 'costs' in da.dims:
            sel['costs'] = 'monetary'
        da = da.sel(sel)
        if 'carriers' in da.dims:
            da = da.max('carriers') if da.notnull().any() else da.isel(carriers=0)
        if 'timesteps' in da.dims:
            return da.values.astype(float)
        v = float(da.values)
        return None if np.isnan(v) else v

    def close(x, y, rtol=1e-6):
        if x is None and y is None:
            return True
        if isinstance(x, np.ndarray) or isinstance(y, np.ndarray):
            if x is None or y is None:
                return False
            x = np.broadcast_to(np.asarray(x, float), np.shape(y) if np.ndim(y) else np.shape(x))
            y = np.broadcast_to(np.asarray(y, float), x.shape)
            return np.allclose(np.nan_to_num(x, nan=0.0), np.nan_to_num(y, nan=0.0), rtol=rtol, atol=1e-9)
        if x is None or y is None:
            return False
        if x == y:
            return True
        return abs(x - y) <= rtol * max(abs(x), abs(y))

    def note(param, lt, v6, v7):
        def s(v):
            if isinstance(v, np.ndarray):
                return f'series(sum={np.nansum(v):.6g}, max={np.nanmax(v):.6g})'
            return repr(v)
        diffs.append(f'{param:38s} {lt:45s} 0.6.8={s(v6)}  0.7={s(v7)}')

    def scalar06(name, lt):
        if name not in a:
            return None
        da = a[name]
        dim = [d for d in da.dims if d.startswith('loc_techs')]
        if not dim:
            return None
        if lt not in da[dim[0]].values:
            return None
        da = da.sel({dim[0]: lt})
        if 'costs' in da.dims:
            da = da.sel(costs='monetary')
        if 'timesteps' in da.dims:
            return da.values.astype(float)
        v = float(da.values)
        return None if np.isnan(v) else v

    def norm_max(v):   # 0.6 inf / missing vs 0.7 missing (= default inf)
        return None if v is None or v == INF else v

    def norm_min(v):
        return None if v is None or v == 0 else v

    loc_techs = sorted(set(map(str, a.loc_techs.values)))
    force = {str(k): bool(v) for k, v in zip(a.loc_techs_finite_resource.values, a.force_resource.values)} \
        if 'force_resource' in a else {}
    for lt in loc_techs:
        loc, tech, remote = lt_split(lt)
        t7 = tech07(loc, tech, remote)
        if t7 is None or t7 not in techs07:
            note('tech missing in 0.7', lt, 'present', None)
            continue
        eq = scalar06('energy_cap_equals', lt)
        cmax = eq if eq is not None else scalar06('energy_cap_max', lt)
        cmin = eq if eq is not None else scalar06('energy_cap_min', lt)
        for p6, p7, v6, nrm in (('energy_cap_max|equals', 'flow_cap_max', cmax, norm_max),
                                ('energy_cap_min|equals', 'flow_cap_min', cmin, norm_min)):
            v7 = v07(p7, loc, t7)
            if not close(nrm(v6), nrm(v7)):
                note(f'{p6}->{p7}', lt, v6, v7)
        seq = scalar06('storage_cap_equals', lt)
        for p6, p7, nrm in (('storage_cap_max', 'storage_cap_max', norm_max),
                            ('storage_cap_min', 'storage_cap_min', norm_min)):
            v6 = seq if seq is not None else scalar06(p6, lt)
            v7 = v07(p7, loc, t7)
            if not close(nrm(v6), nrm(v7)):
                note(f'{p6}->{p7}', lt, v6, v7)
        r_eq = scalar06('energy_cap_per_storage_cap_equals', lt)
        for p6, p7, nrm in (('energy_cap_per_storage_cap_max', 'flow_cap_per_storage_cap_max', norm_max),
                            ('energy_cap_per_storage_cap_min', 'flow_cap_per_storage_cap_min', norm_min)):
            v6 = r_eq if r_eq is not None else scalar06(p6, lt)
            v7 = v07(p7, loc, t7)
            if not close(nrm(v6), nrm(v7)):
                note(f'{p6}->{p7}', lt, v6, v7)
        rc = scalar06('resource_cap_equals', lt)
        if rc is not None:
            for p7 in ('source_cap_max', 'source_cap_min'):
                if not close(rc, v07(p7, loc, t7)):
                    note(f'resource_cap_equals->{p7}', lt, rc, v07(p7, loc, t7))
        for p6, p7, default in (('energy_eff', 'flow_out_eff', 1.0), ('lifetime', 'lifetime', None),
                                ('storage_loss', 'storage_loss', 0.0), ('energy_cap_min_use', 'flow_out_min_relative', 0.0),
                                ('resource_eff', 'source_eff', 1.0), ('energy_ramping', 'flow_ramping', None),
                                ('storage_initial', 'storage_initial', 0.0)):
            v6 = scalar06(p6, lt)
            v7 = v07(p7, loc, t7)
            if v6 is None and v7 is None:
                continue
            if not close(v6 if v6 is not None else default, v7 if v7 is not None else default):
                note(f'{p6}->{p7}', lt, v6, v7)
        # storage: 0.6 energy_eff applies on charge too
        if 'loc_techs_store' in a and lt in a.loc_techs_store.values and remote is None and \
                'loc_techs_supply_plus' in a and lt not in a.loc_techs_supply_plus.values:
            v6 = scalar06('energy_eff', lt)
            v7 = v07('flow_in_eff', loc, t7)
            if not close(v6 if v6 is not None else 1.0, v7 if v7 is not None else 1.0):
                note('energy_eff->flow_in_eff (storage)', lt, v6, v7)
        for p6, p7 in (('cost_energy_cap', 'cost_flow_cap'), ('cost_om_annual', 'cost_om_annual'),
                       ('cost_om_prod', 'cost_flow_out'), ('cost_om_con', 'cost_flow_in'),
                       ('cost_storage_cap', 'cost_storage_cap')):
            v6 = scalar06(p6, lt)
            v7 = v07(p7, loc, t7)
            # links: both engines hold the link cost per end and halve it in the cost sum
            if not close(norm_min(v6), norm_min(v7)):
                note(f'{p6}->{p7}', lt, v6, v7)
        # depreciation: 0.6 annuity vs 0.7 interest + lifetime
        dep6 = scalar06('cost_depreciation_rate', lt)
        ir = v07('cost_interest_rate', loc, t7)
        life = v07('lifetime', loc, t7)
        if dep6 is not None and life:
            ir = ir or 0.0
            dep7 = (1 / life) if ir == 0 else ir * (1 + ir) ** life / ((1 + ir) ** life - 1)
            if not close(dep6, dep7, 1e-6):
                note('cost_depreciation_rate', lt, dep6, dep7)
        # resource
        r6 = scalar06('resource', lt)
        if r6 is not None and not np.all(np.isinf(r6)):
            forced = force.get(lt, False)
            if np.all(r6 <= 0):   # sink
                names = ('sink_use_equals', 'sink_use_max')
                r6 = -r6
            else:
                names = ('source_use_equals', 'source_use_max')
            got = {n: v07(n, loc, t7) for n in names}
            want = names[0] if forced else names[1]
            other = names[1] if forced else names[0]
            if got[want] is None:
                note(f'resource->{want}', lt, r6, got[other] if got[other] is not None else None)
            elif not close(r6, got[want] if isinstance(got[want], np.ndarray) else np.full(r6.shape, got[want])):
                note(f'resource->{want}', lt, r6, got[want])

    # systemwide
    if 'energy_cap_max_systemwide' in a:
        for t, v in zip(a.techs.values, a.energy_cap_max_systemwide.values):
            if np.isnan(v) or v == INF:
                continue
            v7 = v07('flow_cap_max_systemwide', None, str(t))
            if not close(float(v), v7):
                note('energy_cap_max_systemwide', str(t), float(v), v7)
    # time
    if not np.allclose(a.timestep_resolution.values, b.timestep_resolution.values):
        note('timestep_resolution', '-', a.timestep_resolution.values, b.timestep_resolution.values)
    if 'reserve_margin' in a:
        has = any(k.startswith('tempo_rm_cap_') for k in b.data_vars)
        if not has:
            note('reserve_margin', '-', a.reserve_margin.values, None)

    return len(loc_techs), diffs


def compare_pypsa(path06, payload):
    """(any venv with xarray; PyPSA's translation is pure Python) the spec pypsa_runner builds
    (scenario applied, then translate_model, including the extra constraints it adds at solve
    time: link ties, systemwide caps, storage ratios) against the 0.6.8 inputs, per location-tech.
    → (location-techs compared, [difference lines])."""
    import numpy as np
    import xarray as xr
    sys.path.insert(0, str(REPO / 'python'))
    import pypsa_translate as tpy
    from engine_common import merged_tech_def
    from engine_scenario import apply_scenario

    a = xr.open_dataset(path06)
    model = apply_scenario(json.loads(Path(payload).read_text(encoding='utf-8')), lambda _: None)
    spec, _ = tpy.translate_model(model)
    gens = {g['name']: g for g in spec['generators']}
    links = {l['name']: l for l in spec['links']}
    stores = {s['name']: s for s in spec['stores']}
    loads = {l['name']: l for l in spec['loads']}
    ratios = {r['store']: r for r in spec['storage_ratios']}
    ties = {(t['a'], t['b']): t['ratio'] for t in spec['link_ties']}
    yf = spec['meta']['n_hours'] / 8760.0
    hours = float(a.timestep_resolution.sum())
    techs = {t.get('name'): t for t in model.get('technologies') or []}
    loc_cfg = {}
    for loc in model.get('locations') or []:
        for tname, cfg in (loc.get('techs') or {}).items():
            loc_cfg[(tpy.safe_id(loc.get('name') or loc.get('id')), tpy.safe_id(tname))] = (tname, cfg)
    diffs = []
    INF = float('inf')

    def note(what, lt, v6, vp):
        diffs.append(f'{what:38s} {lt:45s} 0.6.8={v6!r}  PyPSA={vp!r}')

    def v6(var, lt, default=None):
        if var not in a:
            return default
        da = a[var]
        dim = [d for d in da.dims if d.startswith('loc_techs')]
        if not dim or lt not in da[dim[0]].values:
            return default
        da = da.sel({dim[0]: lt})
        if 'costs' in da.dims:
            da = da.sel(costs='monetary')
        if 'timesteps' in da.dims:
            return da.values.astype(float)
        v = float(da.values)
        return default if np.isnan(v) else v

    def same(x, y, rtol=1e-6):
        x = None if x in (None, INF) else x
        y = None if y in (None, INF) else y
        if x is None or y is None:
            return x is None and y is None
        return abs(x - y) <= rtol * max(abs(x), abs(y), 1e-9)

    def bounds(lt):
        eq = v6('energy_cap_equals', lt)
        lo = eq if eq is not None else v6('energy_cap_min', lt, 0.0)
        hi = eq if eq is not None else v6('energy_cap_max', lt)
        return (lo or None), hi

    def per_kw_year(lt):   # 0.6.8 annual cost of 1 kW of energy_cap
        return (v6('cost_energy_cap', lt, 0.0) or 0.0) * (v6('cost_depreciation_rate', lt, 0.0) or 0.0) \
            + (v6('cost_om_annual', lt, 0.0) or 0.0)

    def in_set(name, lt):
        return name in a and lt in a[name].values

    loc_techs = sorted(set(map(str, a.loc_techs.values)))
    for lt in loc_techs:
        loc, rest = lt.split('::', 1)
        tech, _, remote = rest.partition(':')
        name = f"{tpy.safe_id(loc)}::{tpy.safe_id(tech)}" + (f":{tpy.safe_id(remote)}" if remote else '')
        lo, hi = bounds(lt)
        eff = v6('energy_eff', lt, 1.0) or 1.0
        om_prod, om_con = v6('cost_om_prod', lt, 0.0) or 0.0, v6('cost_om_con', lt, 0.0) or 0.0
        if remote:                                                    # transmission end
            link = links.get(name)
            if link is None:
                note('link missing', lt, 'present', None)
                continue
            for what, x, y in (('p_nom_min', lo, link['p_nom_min'] or None), ('p_nom_max', hi, link['p_nom_max']),
                               ('efficiency', eff, link['efficiency']),
                               ('capital_cost (pair, per year)', per_kw_year(lt), 2 * link['capital_cost'] / yf),
                               ('marginal_cost', om_prod * eff, link['marginal_cost'])):
                if not same(x, y):
                    note(what, lt, x, y)
            continue
        if in_set('loc_techs_store', lt) and not in_set('loc_techs_supply_plus', lt):   # storage
            st, ch, dis = stores.get(name), links.get(f'{name}::charge'), links.get(f'{name}::discharge')
            if not (st and ch and dis):
                note('storage components missing', lt, 'present', None)
                continue
            seq = v6('storage_cap_equals', lt)
            e_lo = seq if seq is not None else v6('storage_cap_min', lt, 0.0)
            e_hi = seq if seq is not None else v6('storage_cap_max', lt)
            r_eq = v6('energy_cap_per_storage_cap_equals', lt)
            r_lo = r_eq if r_eq is not None else v6('energy_cap_per_storage_cap_min', lt)
            r_hi = r_eq if r_eq is not None else v6('energy_cap_per_storage_cap_max', lt)
            r = ratios.get(name) or {}
            checks = [('e_nom_min', e_lo or None, st['e_nom_min'] or None), ('e_nom_max', e_hi, st['e_nom_max']),
                      ('standing_loss', v6('storage_loss', lt, 0.0) or None, st['standing_loss'] or None),
                      ('store capital_cost per year',
                       (v6('cost_storage_cap', lt, 0.0) or 0.0) * (v6('cost_depreciation_rate', lt, 0.0) or 0.0)
                       or None, (st['capital_cost'] / yf) or None),
                      ('charge p_nom_min', lo, ch['p_nom_min'] or None), ('charge p_nom_max', hi, ch['p_nom_max']),
                      ('charge efficiency', eff, ch['efficiency']), ('discharge efficiency', eff, dis['efficiency']),
                      ('discharge output p_nom_max', hi, dis['p_nom_max'] * eff if dis['p_nom_max'] is not None else None),
                      ('energy_cap cost per year', per_kw_year(lt) or None,
                       (dis['capital_cost'] / (yf * eff)) or None),
                      ('charge tied to discharge', eff, ties.get((ch['name'], dis['name']))),
                      ('ratio min', r_lo, r.get('min')), ('ratio max', r_hi, r.get('max'))]
            for what, x, y in checks:
                if not same(x, y):
                    note(what, lt, x, y)
            continue
        if in_set('loc_techs_conversion', lt):                         # conversion
            link = links.get(name)
            if link is None:
                note('link missing', lt, 'present', None)
                continue
            e_out = link['efficiency']
            for what, x, y in (('efficiency', eff, e_out),
                               ('output p_nom_min', lo, (link['p_nom_min'] or 0) * e_out or None),
                               ('output p_nom_max', hi, link['p_nom_max'] * e_out if link['p_nom_max'] is not None else None),
                               ('cost per output kW and year', per_kw_year(lt) or None,
                                (link['capital_cost'] / (yf * e_out)) or None),
                               ('marginal_cost per input', om_prod * eff + om_con, link['marginal_cost'])):
                if not same(x, y):
                    note(what, lt, x, y)
            continue
        res = v6('resource', lt)
        if in_set('loc_techs_demand', lt):                             # demand / optional sink
            if res is None:
                continue
            want = float(np.nansum(-res))
            if name in loads:
                got = float(sum(loads[name]['p_set']))
            elif name in gens:
                g = gens[name]
                got = float(g['p_nom'] * sum(-v for v in g['p_min_pu']))
                if not same(-om_con, g['marginal_cost']):
                    note('sink marginal_cost (= -om_con)', lt, -om_con, g['marginal_cost'])
            else:
                note('demand missing', lt, 'present', None)
                continue
            if not same(want, got):
                note('demand energy over the window', lt, want, got)
            continue
        g = gens.get(name)                                             # supply / supply_plus
        if g is None:
            note('generator missing', lt, 'present', None)
            continue
        for what, x, y in (('p_nom_min', lo, g['p_nom_min'] or None), ('p_nom_max', hi, g['p_nom_max']),
                           ('capital_cost per year', per_kw_year(lt) or None, (g['capital_cost'] / yf) or None),
                           ('marginal_cost', om_prod + om_con / eff, g['marginal_cost'])):
            if not same(x, y):
                note(what, lt, x, y)
        if res is not None and not np.all(np.isinf(res)):
            tname, cfg = loc_cfg.get((tpy.safe_id(loc), tpy.safe_id(tech)), (None, None))
            constraints, _ = merged_tech_def(techs.get(tname) or {}, cfg)
            per_cap = str(constraints.get('resource_unit') or '') == 'energy_per_cap'
            produce = res * (v6('resource_eff', lt, 1.0) or 1.0) * eff          # energy per step
            cap = (hi if hi not in (None, INF) else None) or 1.0
            cf = np.clip(produce / a.timestep_resolution.values / (1.0 if per_cap else cap), 0, 1)
            if g['p_max_pu'] is None:
                note('availability', lt, f'sum {float(np.sum(cf * a.timestep_resolution.values)):.6g} h', None)
            elif not same(float(np.sum(cf * a.timestep_resolution.values)), float(sum(g['p_max_pu'])), 1e-5):
                note('availability (full-load hours)', lt, float(np.sum(cf * a.timestep_resolution.values)),
                     float(sum(g['p_max_pu'])))
            forced = bool(v6('force_resource', lt, 0.0))
            if forced != (g['p_min_pu'] is not None and same(sum(g['p_min_pu']), sum(g['p_max_pu'] or [0]))):
                note('force_resource', lt, forced, g['p_min_pu'] is not None)
        mu = v6('energy_cap_min_use', lt)
        if mu and not (g['p_min_pu'] and min(g['p_min_pu']) >= min(mu, min(g['p_max_pu'] or [1.0])) - 1e-9):
            note('energy_cap_min_use (p_min_pu)', lt, mu, None if not g['p_min_pu'] else min(g['p_min_pu']))
    if 'energy_cap_max_systemwide' in a:
        sw = {s['tech']: s for s in spec['systemwide']}
        for t, v in zip(a.techs.values, a.energy_cap_max_systemwide.values):
            if not np.isnan(v) and v != INF:
                got = next((s['max'] for k, s in sw.items() if tpy.safe_id(k) == tpy.safe_id(str(t))), None)
                if not same(float(v), got):
                    note('energy_cap_max_systemwide', str(t), float(v), got)
    if not same(hours, spec['meta']['n_hours'] * 1.0):
        note('modelled hours', '-', hours, spec['meta']['n_hours'])
    return len(loc_techs), diffs


def _venv_python(name):
    base = Path(os.environ.get('APPDATA', '')) / 'TEMPO' / name
    for rel in ('Scripts/python.exe', 'bin/python'):
        if (base / rel).exists():
            return str(base / rel)
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('payloads', nargs='*')
    ap.add_argument('--auto', action='store_true', help='use the venvs under %%APPDATA%%/TEMPO')
    ap.add_argument('--python06')
    ap.add_argument('--python07')
    ap.add_argument('--_dump', nargs=3, help=argparse.SUPPRESS)
    ap.add_argument('--_compare', nargs=2, help=argparse.SUPPRESS)
    ap.add_argument('--_compare_pypsa', nargs=2, help=argparse.SUPPRESS)
    args = ap.parse_args()
    if args._dump:
        _dump(*args._dump)
        return 0
    if args._compare:
        n, diffs = compare(*args._compare)
        print(json.dumps({'compared': n, 'diffs': diffs}))
        return 0
    if args._compare_pypsa:
        n, diffs = compare_pypsa(*args._compare_pypsa)
        print(json.dumps({'compared': n, 'diffs': diffs}))
        return 0
    py06 = args.python06 or (_venv_python('calliope-venv') if args.auto else None)
    py07 = args.python07 or (_venv_python('calliope07-venv') if args.auto else None)
    if not (py06 and py07 and args.payloads):
        ap.error('give the payload(s) and --auto or both --python06 / --python07')
    failed = 0
    for payload in args.payloads:
        with tempfile.TemporaryDirectory() as tmp:
            nc = {e: str(Path(tmp) / f'in{e}.nc') for e in ('06', '07')}
            for e, py in (('06', py06), ('07', py07)):
                r = subprocess.run([py, __file__, '--_dump', e, payload, nc[e]], capture_output=True, text=True)
                if r.returncode or not Path(nc[e]).exists():
                    print(r.stdout[-3000:], r.stderr[-3000:])
                    raise SystemExit(f'{payload}: building on {e} failed')
            outs = {}
            for engine, flag, other in (('Calliope 0.7', '--_compare', nc['07']), ('PyPSA', '--_compare_pypsa', payload)):
                r = subprocess.run([py07, __file__, flag, nc['06'], other], capture_output=True, text=True)
                if r.returncode:
                    print(r.stderr[-3000:])
                    raise SystemExit(f'{payload}: {engine} comparison failed')
                outs[engine] = json.loads(r.stdout.strip().splitlines()[-1])
        for engine, out in outs.items():
            print(f"{payload} [{engine}]: {out['compared']} location-techs compared, "
                  f"{len(out['diffs'])} difference(s)")
            for d in out['diffs']:
                print('  ', d)
            failed += bool(out['diffs'])
    print('AUDIT PASSED' if not failed else f'AUDIT FAILED ({failed} engine comparison(s) with differences)')
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
