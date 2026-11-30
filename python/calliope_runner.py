#!/usr/bin/env python3
"""
Calliope Model Runner
---------------------
Accepts a model configuration JSON file, converts it to Calliope YAML format,
runs the optimisation, and writes results to an output JSON file.

Usage:
    python calliope_runner.py <input_json> <output_json>
"""

import sys
import json
import os
import tempfile
import shutil
import traceback
import logging
import threading
from pathlib import Path

# NumPy 2.0 compatibility shim — must run before pyomo/calliope are imported
try:
    import numpy as _np
    if not hasattr(_np, 'float_'):
        _np.float_ = _np.float64
    if not hasattr(_np, 'complex_'):
        _np.complex_ = _np.complex128
    if not hasattr(_np, 'object_'):
        _np.object_ = object
    if not hasattr(_np, 'bool_'):
        _np.bool_ = _np.bool_  # still exists in NumPy 2.x
    if not hasattr(_np, 'int_'):
        _np.int_ = _np.intp
except Exception:
    pass

# Thread-local storage so each job thread can have its own log callback
_thread_local = threading.local()


# ---------------------------------------------------------------------------
# Bundled solver helper
# ---------------------------------------------------------------------------

def _setup_bundled_solver():
    """
    Prepend the repo's ``solvers/<platform>/`` directory to PATH so that
    Pyomo can find ``cbc`` (or ``glpk``) without any system-wide install.

    Works both in development (relative to this file) and when packaged inside
    an Electron asar.unpacked bundle (CALLIOPE_SOLVER_DIR env var override).
    """
    import platform as _platform

    # Allow electron/main.cjs to pass an explicit path via env var
    override = os.environ.get('CALLIOPE_SOLVER_DIR', '').strip()
    if override:
        solver_dirs = [Path(override)]
    else:
        # Resolve the repo root: this file lives at  <repo>/python/calliope_runner.py
        repo_root = Path(__file__).resolve().parent.parent
        system = _platform.system().lower()   # 'windows', 'linux', 'darwin'
        platform_dir = {
            'windows': 'windows',
            'linux':   'linux',
            'darwin':  'mac',
        }.get(system, system)
        solver_dirs = [
            repo_root / 'solvers' / platform_dir,
            repo_root / 'solvers' / 'windows',   # fallback for Windows-only bundles
        ]

    added = []
    for d in solver_dirs:
        if d.is_dir():
            s = str(d)
            if s not in os.environ.get('PATH', '').split(os.pathsep):
                os.environ['PATH'] = s + os.pathsep + os.environ.get('PATH', '')
                added.append(s)

    if added:
        log(f"  Bundled solver dir added to PATH: {', '.join(added)}")

    import shutil as _shutil
    import importlib.util as _ilu2
    if _shutil.which('cbc') or _shutil.which('cbc.exe'):
        log("  CBC solver found on PATH \u2713")
    else:
        log("  WARNING: cbc not found on PATH \u2014 run scripts/download_cbc.ps1 or install coinor-cbc")

# ---------------------------------------------------------------------------
# OEO Tech Database integration (optional – graceful fallback if offline)
# ---------------------------------------------------------------------------

try:
    # Allow running from the repo root or from the python/ sub-directory
    _this_dir = Path(__file__).resolve().parent
    if str(_this_dir) not in sys.path:
        sys.path.insert(0, str(_this_dir.parent))  # add repo root
    if str(_this_dir) not in sys.path:
        sys.path.insert(0, str(_this_dir))          # add python/

    from python.services.tech_database import (
        get_technology,
        is_api_available,
        TechDatabaseOfflineError,
        TechNotFoundError,
        configure as configure_tech_db,
    )
    from python.adapters.calliope_adapter import enrich_calliope_tech_dict, to_calliope_tech

    _OEO_INTEGRATION_AVAILABLE = True
except ImportError:
    _OEO_INTEGRATION_AVAILABLE = False

logging.basicConfig(level=logging.WARNING)


def log(msg):
    """Print a tagged log line, or call the per-thread log callback if set."""
    fn = getattr(_thread_local, 'log_fn', None)
    if fn is not None:
        fn(f"[CALLIOPE] {msg}")
    else:
        print(f"[CALLIOPE] {msg}", flush=True)


# ---------------------------------------------------------------------------
# Value helpers
# ---------------------------------------------------------------------------

def convert_value(val):
    """Convert JS 'inf' / '.inf' strings or sanitized-infinity numbers to Python float.

    The browser's sanitizeInfinity() converts JS Infinity → 1e15 and -Infinity → -1e15
    so that JSON serialisation doesn't turn them into null.  Detect that convention here
    and restore the proper Python float so that later inf-checks work correctly.
    """
    if isinstance(val, str):
        if val.lower() in ('inf', '.inf'):
            return float('inf')
        if val.lower() in ('-inf', '-.inf'):
            return float('-inf')
    # Sanitized-infinity sentinel: JS uses ±1e15; anything >= 1e14 is effectively unlimited.
    if isinstance(val, (int, float)) and not isinstance(val, bool):
        if val >= 1e14:
            return float('inf')
        if val <= -1e14:
            return float('-inf')
    return val


def _represent_float(dumper, value):
    """Custom YAML float representer: float('inf') → .inf."""
    import yaml
    if value == float('inf'):
        return dumper.represent_scalar('tag:yaml.org,2002:float', '.inf')
    if value == float('-inf'):
        return dumper.represent_scalar('tag:yaml.org,2002:float', '-.inf')
    return yaml.Dumper.represent_float(dumper, value)


def dump_yaml(data):
    """Dump a dict to a YAML string, preserving .inf correctly."""
    import yaml

    class _Dumper(yaml.Dumper):
        pass

    _Dumper.add_representer(float, _represent_float)
    return yaml.dump(data, Dumper=_Dumper, default_flow_style=False,
                     allow_unicode=True)


# ---------------------------------------------------------------------------
# Model component builders
# ---------------------------------------------------------------------------

def _safe_id(name):
    """Sanitize a string for use as a Calliope tech/location identifier.
    Calliope uses '::' as loc/tech/carrier separator and ':' as transmission suffix;
    if names contain these, MultiIndex parsing will crash with 'Length of names must
    match number of levels in MultiIndex'."""
    import re
    s = str(name).strip()
    s = s.replace('::', '__').replace(':', '_')  # strip calliope-reserved separators
    s = re.sub(r'[^A-Za-z0-9_\-]', '_', s)      # remove other illegal chars (space, /, etc)
    s = re.sub(r'_+', '_', s).strip('_')          # collapse repeated underscores
    return s or 'unknown'  # preserve original case — calliope is case-sensitive


def imported_model_run_extras(meta_run):
    """Model-level settings carried from an imported Calliope 0.6 YAML
    (metadata.runConfig): group_constraints, reserve_margin, objective cost classes.
    They change the optimum (e.g. Calliope-Italy's 100% renewable share), so they
    must reach the generated model.  Tech/loc ids in group constraints are
    normalised the same way the runner writes techs and locations."""
    meta_run = meta_run or {}
    extras = {}
    gc_in = meta_run.get('group_constraints') or {}
    if gc_in:
        gc_out = {}
        for name, gc in gc_in.items():
            gc = dict(gc)
            if isinstance(gc.get('techs'), list):
                gc['techs'] = [_safe_id(t) for t in gc['techs']]
            if isinstance(gc.get('locs'), list):
                gc['locs'] = [_safe_id(l).lower() for l in gc['locs']]
            # Calliope <0.6.5 `supply_share_*` is a share over supply techs only.
            # 0.6.8's `carrier_prod_share_*` also counts conversion output, so a
            # rename would change its meaning (Calliope-Italy's 100% renewable
            # share would forbid its synthetic-gas turbines). 0.6.8 has no
            # supply-only equivalent: drop it, as 0.6.8 itself ignores the key.
            for suffix in ('min', 'max', 'equals'):
                if gc.pop(f'supply_share_{suffix}', None) is not None:
                    log(f"  [CONFIG] group constraint '{name}': legacy supply_share_{suffix} "
                        f"has no Calliope 0.6.8 equivalent (carrier_prod_share also counts "
                        f"conversion output) — dropped")
            if not (set(gc) - {'techs', 'locs', 'exists'}):
                continue  # no constraint left in this group
            gc_out[name] = gc
        extras['group_constraints'] = gc_out
    if meta_run.get('reserve_margin'):
        extras['reserve_margin'] = dict(meta_run['reserve_margin'])
    if meta_run.get('objective_cost_class'):
        extras['objective_cost_class'] = dict(meta_run['objective_cost_class'])
    return extras


def normalize_override_ids(override):
    """Copy of an imported override with ids written the way the runner writes the
    model: techs via _safe_id, locations via _safe_id().lower(), link keys 'a,b',
    group-constraint techs/locs, and file=x.csv:COL columns lowercased (as the
    CSV headers are). Without this, `locations: {CNOR: ...}` would define new
    locations next to the generated `cnor`."""
    def _techs(d):
        return {_safe_id(t): _vals(v) for t, v in d.items()} if isinstance(d, dict) else d

    def _vals(v):
        if isinstance(v, dict):
            return {k: (_techs(x) if k == 'techs' else _vals(x)) for k, x in v.items()}
        if isinstance(v, str) and v.startswith('file=') and ':' in v[5:]:
            fname, col = v[5:].split(':', 1)
            return f'file={fname}:{_safe_id(col).lower()}'
        return v

    out = {}
    for key, val in (override or {}).items():
        if key == 'locations' and isinstance(val, dict):
            out[key] = {_safe_id(l).lower(): _vals(v) for l, v in val.items()}
        elif key == 'links' and isinstance(val, dict):
            out[key] = {','.join(_safe_id(p).lower() for p in k.split(',')): _vals(v) for k, v in val.items()}
        elif key == 'techs':
            out[key] = _techs(val)
        elif key == 'group_constraints' and isinstance(val, dict):
            out[key] = {}
            for name, gc in val.items():
                gc = dict(gc) if isinstance(gc, dict) else gc
                if isinstance(gc, dict) and isinstance(gc.get('techs'), list):
                    gc['techs'] = [_safe_id(t) for t in gc['techs']]
                if isinstance(gc, dict) and isinstance(gc.get('locs'), list):
                    gc['locs'] = [_safe_id(l).lower() for l in gc['locs']]
                out[key][name] = gc
        else:
            out[key] = val
    return out


def _spore_summary(results_ds):
    """Per-SPORE extract: capacities per loc::tech, storage capacities, and annual
    production / consumption per loc::tech::carrier (transmission flows included,
    for line capacity factors; el_curtailment consumption for curtailment)."""
    def _series(name, sum_time=False):
        if name not in results_ds:
            return {}
        da = results_ds[name]
        if sum_time and 'timesteps' in da.dims:
            da = da.sum('timesteps')
        return {str(k): float(v) for k, v in da.to_series().items() if v == v and abs(v) > 1e-9}
    return {
        'cost': float(results_ds['cost'].sel(costs='monetary').sum().values),
        'capacities': _series('energy_cap'),
        'storage_capacities': _series('storage_cap'),
        'generation': _series('carrier_prod', sum_time=True),
        'consumption': _series('carrier_con', sum_time=True),
    }


def _run_lombardi_spores(model, plan, slack_group):
    """Run the Lombardi-2020 SPORES schedule on a solved cost-optimal model and
    return {'spores_data': [...], 'spores_meta': {...}} (SPORES-only keys; the
    frozen single-run contract is untouched)."""
    import time as _time
    from spores_lombardi import run_lombardi_spores, expand_schedule
    try:
        import psutil as _psutil
        _proc = _psutil.Process()
    except Exception:
        _proc = None

    def _peak_mb():
        if _proc is None:
            return None
        mi = _proc.memory_info()
        return round(getattr(mi, 'peak_wset', mi.rss) / 2**20, 1)

    inputs = model._model_data
    potentials = {}
    for var in ('energy_cap_max', 'storage_cap_max'):
        if var in inputs:
            potentials[var] = {str(k): float(v) for k, v in inputs[var].to_series().items()
                               if v == v and abs(v) != float('inf')}
    n_hours = float(inputs.timestep_resolution.sum().values) if 'timestep_resolution' in inputs else None

    spores = [{'spore_id': 0, 'stage': 'cost_optimal', 'target': None, 'iteration': 0,
               'slack': plan.get('slack'), **_spore_summary(model.results),
               'seconds': None, 'peak_mem_mb': _peak_mb()}]
    t_prev = [_time.time()]

    def _on_spore(step, new, _cost):
        now = _time.time()
        spores.append({'spore_id': step['spore'], 'stage': step['stage'], 'target': step['target'],
                       'iteration': step['iteration'], 'slack': plan.get('slack'),
                       **_spore_summary(new.results),
                       'seconds': round(now - t_prev[0], 1), 'peak_mem_mb': _peak_mb()})
        t_prev[0] = now

    planned = len(expand_schedule(plan))
    try:
        run_lombardi_spores(model, plan, slack_group, log, _on_spore)
    except Exception as e:
        import traceback as _tb
        log(f"  [SPORES] stopped after {len(spores) - 1}/{planned} SPORES: {e}")
        log(_tb.format_exc())
    log(f"  [SPORES] collected {len(spores) - 1}/{planned} SPORES")
    return {
        'spores_data': spores,
        'spores_meta': {
            'algorithm': 'lombardi2020', 'plan': plan, 'planned': planned,
            'cost_optimal': spores[0]['cost'],
            'slacked_cost': (1 + float(plan['slack'])) * spores[0]['cost'],
            'potentials': potentials, 'hours': n_hours,
        },
    }


def _patch_calliope_get_var():
    """Calliope 0.6.8 + Pyomo >= 6.x: get_var() infers a component's dims from an
    index set named '<name>_index', but Pyomo now names implicit product sets
    'SetProduct_OrderedSet'.  Multi-dimensional Params then get one dim name for a
    2-level index ("Length of names must match number of levels in MultiIndex"),
    which breaks model.backend.rerun() / access_model_inputs() — i.e. SPORES
    reruns.  Infer dims from the product set's subsets instead."""
    try:
        import calliope.backend.pyomo.util as _cu
        import calliope.backend.pyomo.interface as _ci
    except Exception:
        return
    if getattr(_cu.get_var, '_tempo_patched', False):
        return
    _orig = _cu.get_var

    def get_var(backend_model, var, dims=None, sparse=False, expr=False):
        if not dims:
            comp = getattr(backend_model, var, None)
            idx = comp.index_set() if comp is not None and comp.is_indexed() else None
            if idx is not None and (idx.dimen or 0) > 1 and idx.name != var + '_index':
                dims = [s.name for s in idx.subsets()]
        return _orig(backend_model, var, dims=dims, sparse=sparse, expr=expr)

    get_var._tempo_patched = True
    _cu.get_var = get_var
    _ci.get_var = get_var


def _tech_id(tech):
    """Derive a clean snake_case Calliope tech identifier."""
    return _safe_id(tech.get('name') or tech.get('id') or 'unknown')


# ---------------------------------------------------------------------------
# Default parameters for each link type (mirrors src/config/linkTypes.js)
# ---------------------------------------------------------------------------

_LINK_TYPE_DEFAULTS = {
    'hvac_overhead':   {'calliopeTech': 'hvac_overhead_lines',       'carrier': 'electricity', 'energy_eff': 0.98, 'lifetime': 40, 'energy_cap_per_distance': 0.91},
    'hvdc_overhead':   {'calliopeTech': 'hvdc_overhead_lines',        'carrier': 'electricity', 'energy_eff': 0.97, 'lifetime': 40, 'energy_cap_per_distance': 1.10},
    'hvac_cable':      {'calliopeTech': 'hvac_underground_cables',    'carrier': 'electricity', 'energy_eff': 0.97, 'lifetime': 40, 'energy_cap_per_distance': 3.00},
    'hvdc_subsea':     {'calliopeTech': 'hvdc_subsea_cables',         'carrier': 'electricity', 'energy_eff': 0.96, 'lifetime': 40, 'energy_cap_per_distance': 4.50},
    'district_heat':   {'calliopeTech': 'district_heating_networks',  'carrier': 'heat',        'energy_eff': 0.90, 'lifetime': 40, 'energy_cap_per_distance': 0.60},
    'district_cooling':{'calliopeTech': 'district_cooling_networks',  'carrier': 'cooling',     'energy_eff': 0.92, 'lifetime': 40, 'energy_cap_per_distance': 0.70},
    'h2_pipeline':     {'calliopeTech': 'hydrogen_pipelines',         'carrier': 'hydrogen',    'energy_eff': 0.98, 'lifetime': 40, 'energy_cap_per_distance': 1.20},
    'h2_truck':        {'calliopeTech': 'hydrogen_truck',             'carrier': 'hydrogen',    'energy_eff': 0.95, 'lifetime': 15, 'energy_cap_per_distance': 0.20},
    'gas_pipeline':    {'calliopeTech': 'natural_gas_pipelines',      'carrier': 'gas',         'energy_eff': 0.99, 'lifetime': 50, 'energy_cap_per_distance': 0.50},
    'biogas_pipeline': {'calliopeTech': 'biogas_pipelines',           'carrier': 'biogas',      'energy_eff': 0.98, 'lifetime': 30, 'energy_cap_per_distance': 0.40},
    'co2_pipeline':    {'calliopeTech': 'co2_pipelines',              'carrier': 'co2',         'energy_eff': 0.99, 'lifetime': 40, 'energy_cap_per_distance': 0.80},
    'biomass_truck':   {'calliopeTech': 'biomass_truck',              'carrier': 'biomass',     'energy_eff': 0.97, 'lifetime': 15, 'energy_cap_per_distance': 0.10},
    'biomass_train':   {'calliopeTech': 'biomass_train',              'carrier': 'biomass',     'energy_eff': 0.98, 'lifetime': 30, 'energy_cap_per_distance': 0.05},
    'oil_pipeline':    {'calliopeTech': 'oil_pipelines',              'carrier': 'oil',         'energy_eff': 0.995,'lifetime': 50, 'energy_cap_per_distance': 0.45},
    'oil_truck':       {'calliopeTech': 'fuel_truck',                 'carrier': 'oil',         'energy_eff': 0.98, 'lifetime': 15, 'energy_cap_per_distance': 0.15},
    'water_pipeline':  {'calliopeTech': 'water_pipelines',            'carrier': 'water',       'energy_eff': 0.99, 'lifetime': 60, 'energy_cap_per_distance': 0.30},
}


# ---------------------------------------------------------------------------
# OEO API enrichment helper
# ---------------------------------------------------------------------------

def _enrich_tech_from_oeo_api(tech: dict, oeo_api_id: str) -> dict:
    """
    Attempt to fetch updated parameters for *tech* from the OEO API and merge
    them into the existing tech dict (in Calliope format).

    Returns the (possibly enriched) tech dict unchanged if:
    - the OEO integration modules are not importable, or
    - the API is offline, or
    - the technology is not found in the API catalog.

    Parameters
    ----------
    tech : dict
        Existing technology dict in the shape the UI sends
        (keys: name, parent, essentials, constraints, costs, …).
    oeo_api_id : str
        The identifier to look up in the OEO API.

    Returns
    -------
    dict  – enriched (or original) tech dict.
    """
    if not _OEO_INTEGRATION_AVAILABLE:
        return tech

    try:
        oeo_tech = get_technology(oeo_api_id)
    except TechDatabaseOfflineError:
        log(f"  [OEO] API offline – using local data for '{oeo_api_id}'")
        return tech
    except TechNotFoundError:
        log(f"  [OEO] '{oeo_api_id}' not in API catalog – keeping local data")
        return tech
    except Exception as exc:
        log(f"  [OEO] Unexpected error for '{oeo_api_id}': {exc}")
        return tech

    # Build a minimal Calliope-style dict from the tech (as the runner expects)
    # so enrich_calliope_tech_dict can merge into it.
    tid = _tech_id(tech)
    existing_block = {
        tid: {
            'essentials': tech.get('essentials', {
                'name': tech.get('name', tid),
                'parent': tech.get('parent', 'supply'),
                'carrier_out': 'electricity',
            }),
            'constraints': tech.get('constraints', {}),
            'costs': tech.get('costs', {}),
        }
    }

    try:
        enriched_block = enrich_calliope_tech_dict(
            existing_block, oeo_tech, overwrite=True
        )
        # Unpack back into the flat tech dict the runner uses
        enriched_def = enriched_block[tid]
        result = dict(tech)
        result['essentials'] = enriched_def.get('essentials', tech.get('essentials', {}))
        result['constraints'] = enriched_def.get('constraints', tech.get('constraints', {}))
        result['costs'] = enriched_def.get('costs', tech.get('costs', {}))
        log(f"  [OEO] Enriched '{tid}' with live data (source: {oeo_tech.source_url or 'API'})")
        return result
    except Exception as exc:
        log(f"  [OEO] Enrichment merge failed for '{tid}': {exc} – keeping local data")
        return tech


def enrich_technologies_from_oeo_api(technologies: list) -> list:
    """
    Attempt to enrich *all* technologies in the list with live OEO API data.

    This function is called automatically in ``run_model()`` when the API is
    reachable.  Each technology is matched to an OEO API identifier using a
    best-effort name-normalisation strategy.

    Parameters
    ----------
    technologies : list[dict]
        The technologies list from the model payload.

    Returns
    -------
    list[dict]  – (possibly partially) enriched technologies.
    """
    if not _OEO_INTEGRATION_AVAILABLE:
        return technologies

    if not is_api_available():
        log("[OEO] Tech Database API unreachable – running with local technology data.")
        return technologies

    log(f"[OEO] Tech Database API is online – enriching {len(technologies)} technologies …")

    enriched = []
    for tech in technologies:
        # Derive the API lookup ID: prefer explicit 'id' field, otherwise normalise name
        api_id = (
            tech.get('id')
            or tech.get('name', '')
        ).replace(' ', '_').lower()

        enriched.append(_enrich_tech_from_oeo_api(tech, api_id))

    return enriched


def build_techs_config(technologies):
    """Convert the app's technology list to a Calliope `techs:` dict."""
    techs = {}
    for tech in technologies:
        tid = _tech_id(tech)
        cfg = {}

        essentials = tech.get('essentials', {})
        if essentials:
            # Keep 'parent' first for readability
            ess = {'parent': essentials.get('parent', tech.get('parent', 'supply'))}
            for k, v in essentials.items():
                if k != 'parent' and v is not None:
                    # Skip null/None values — they would appear as 'carrier_in: null' in the
                    # generated YAML which confuses Calliope's strict tech-type validation
                    # (especially for transmission techs where only 'carrier' is expected).
                    ess[k] = v

            # Safety net: Calliope 0.6 requires 'carrier' (not carrier_out) for storage
            # and transmission types.  If the importer didn't set it but carrier_out is
            # present, promote carrier_out → carrier and remove the directional field.
            parent_type = ess.get('parent', '')
            if parent_type in ('storage', 'transmission'):
                if 'carrier' not in ess:
                    fallback = ess.pop('carrier_out', None) or ess.pop('carrier_in', None) or 'electricity'
                    ess['carrier'] = fallback
                # Always drop carrier_out/carrier_in for these types to avoid Calliope confusion
                ess.pop('carrier_out', None)
                ess.pop('carrier_in', None)
            elif parent_type in ('demand', 'unmet_demand'):
                # demand requires carrier_in; drop carrier_out if accidentally set
                if 'carrier_in' not in ess:
                    fallback = ess.pop('carrier_out', None) or ess.get('carrier') or 'electricity'
                    ess['carrier_in'] = fallback
                ess.pop('carrier_out', None)
                ess.pop('carrier', None)

            cfg['essentials'] = ess
        else:
            cfg['essentials'] = {
                'name': tech.get('name', tid),
                'parent': tech.get('parent', 'supply'),
                'carrier_out': 'electricity',
            }

        constraints = tech.get('constraints', {})
        if constraints:
            cfg['constraints'] = {k: convert_value(v) for k, v in constraints.items()}

        costs = tech.get('costs', {})
        if costs:
            cfg['costs'] = {
                cost_class: (
                    {k: convert_value(v) for k, v in cost_vals.items()}
                    if isinstance(cost_vals, dict)
                    else convert_value(cost_vals)
                )
                for cost_class, cost_vals in costs.items()
            }

        techs[tid] = cfg
    return techs


def build_locations_config(locations, location_tech_assignments, technologies):
    """Convert the app's location list + assignments to Calliope `locations:` dict."""
    # Build mapping from any form of tech reference → calliope tech id
    tech_id_map = {}
    # Vintaged residual techs (Scenario Studio myopic pathways) carry per-location
    # energy_cap_equals in loc.techs; their overrides must survive even in
    # assignment mode, where ordinary per-loc overrides are dropped.
    vintaged_ids = set()
    for tech in technologies:
        tid = _tech_id(tech)
        tech_id_map[tid] = tid
        tech_id_map[tech.get('id', tid)] = tid
        tech_id_map[tech.get('name', tid)] = tid
        if tech.get('_vintaged') or str(tech.get('name', '')).endswith('_existing'):
            vintaged_ids.add(tid)

    # Tech labels that represent transmission hub / substation nodes in input
    # datasets (e.g. Chilean grid templates).  These are NOT valid Calliope
    # supply/demand techs — they appear in location data purely as topology
    # markers.  In Calliope 0.6 transmission techs belong under `links:`, NOT
    # under `locations.X.techs`, so we must silently skip them here rather
    # than trying to add them to the locations block.
    _HUB_LABELS = {
        'substation', 'transformer', 'bus', 'hub', 'switching_station',
        'transmission_hub', 'node',
    }
    # Accumulate skip counts per label for a single summary log line.
    _skipped_hub: dict[str, int] = {}
    _skipped_unknown: list[tuple[str, str]] = []  # (ref, loc_id) pairs

    locs = {}
    for loc in locations:
        raw_id = loc.get('id') or loc.get('name') or 'loc'
        loc_id = _safe_id(raw_id).lower()  # Calliope normalises loc keys to lowercase

        cfg = {}
        lat = loc.get('lat') or loc.get('latitude')
        lng = loc.get('lng') or loc.get('lon') or loc.get('longitude')
        if lat is not None and lng is not None:
            cfg['coordinates'] = {'lat': lat, 'lon': lng}

        # Assignments may be keyed by original id or normalised id.
        # Fall back to the location's own techs dict (set when loading templates)
        # so that template models work without needing explicit locationTechAssignments.
        assigned_from_assignments = (location_tech_assignments.get(raw_id) or
                                     location_tech_assignments.get(loc_id) or [])
        loc_techs_direct = loc.get('techs') or {}
        assigned = assigned_from_assignments if assigned_from_assignments else list(loc_techs_direct.keys())
        use_direct = not assigned_from_assignments  # preserve per-loc overrides only when reading from loc.techs

        if assigned:
            resolved = {}
            for ref in assigned:
                normalized = ref.replace(' ', '_').lower()
                tech_key = tech_id_map.get(ref) or tech_id_map.get(normalized)
                if tech_key:
                    # When reading directly from the imported location's techs dict,
                    # preserve any per-location constraint overrides (e.g. resource: file=
                    # or energy_cap_equals) instead of always setting None.
                    if use_direct or tech_key in vintaged_ids:
                        per_loc = loc_techs_direct.get(ref) or loc_techs_direct.get(normalized)
                        resolved[tech_key] = per_loc if isinstance(per_loc, dict) else None
                    else:
                        resolved[tech_key] = None
                elif normalized in _HUB_LABELS:
                    # Hub/substation marker — skip silently, count for summary
                    _skipped_hub[normalized] = _skipped_hub.get(normalized, 0) + 1
                else:
                    _skipped_unknown.append((ref, raw_id))
            if resolved:
                cfg['techs'] = resolved

        locs[loc_id] = cfg

    # Emit concise summary lines instead of per-location noise
    if _skipped_hub:
        summary = ', '.join(f"'{k}' x{v}" for k, v in sorted(_skipped_hub.items()))
        log(f"  Hub/substation labels skipped (topology-only, not Calliope techs): {summary}")
    if _skipped_unknown:
        # Group by ref name to avoid flooding logs
        from collections import Counter
        counts = Counter(ref for ref, _ in _skipped_unknown)
        summary = ', '.join(f"'{k}' x{v}" for k, v in counts.most_common(10))
        if len(counts) > 10:
            summary += f' ... ({len(counts)} distinct refs total)'
        log(f"  Skipped {len(_skipped_unknown)} undefined tech refs: {summary}")

    return locs


def _ensure_link_techs_defined(techs_dict, links):
    """
    For each link that references a tech not yet in *techs_dict*, auto-generate
    a minimal transmission tech entry using _LINK_TYPE_DEFAULTS.
    Modifies *techs_dict* in-place.
    """
    for link in links:
        # Derive the Calliope tech key used by this link
        tech_key = link.get('tech')
        if not tech_key:
            link_type = link.get('linkType')
            if link_type and link_type in _LINK_TYPE_DEFAULTS:
                tech_key = _LINK_TYPE_DEFAULTS[link_type]['calliopeTech']
            else:
                tech_key = 'ac_transmission'
        tech_key = tech_key.replace(' ', '_').lower()

        if tech_key in techs_dict:
            continue  # already defined – nothing to add

        # Try to build from _LINK_TYPE_DEFAULTS
        link_type = link.get('linkType', '')
        defaults = _LINK_TYPE_DEFAULTS.get(link_type, {})
        carrier = link.get('carrier') or defaults.get('carrier', 'electricity')
        energy_eff = defaults.get('energy_eff', 0.95)
        lifetime = defaults.get('lifetime', 25)
        energy_cap_per_distance = defaults.get('energy_cap_per_distance', 1.0)

        log(f"  Auto-defining missing transmission tech '{tech_key}' (carrier: {carrier})")
        techs_dict[tech_key] = {
            'essentials': {
                'name': tech_key.replace('_', ' ').title(),
                'parent': 'transmission',
                'carrier': carrier,
            },
            'constraints': {
                'energy_cap_max': float('inf'),
                'energy_eff': energy_eff,
                'lifetime': lifetime,
            },
            'costs': {
                'monetary': {
                    'interest_rate': 0.05,
                    'energy_cap_per_distance': energy_cap_per_distance,
                }
            },
        }


def build_links_config(links):
    """Convert the app's links list to a Calliope `links:` dict."""
    calliope_links = {}
    for link in links:
        from_loc = _safe_id(link.get('from') or '').lower()
        to_loc = _safe_id(link.get('to') or '').lower()
        if not from_loc or not to_loc:
            continue

        # New format: single 'tech' string (Calliope tech key)
        # Fallback: legacy 'techs' list, then default
        tech_field = link.get('tech')
        if not tech_field:
            link_type = link.get('linkType')
            if link_type and link_type in _LINK_TYPE_DEFAULTS:
                tech_field = _LINK_TYPE_DEFAULTS[link_type]['calliopeTech']
            else:
                old_techs = link.get('techs')
                tech_field = (old_techs[0] if old_techs else None) or 'ac_transmission'
        tech_key = tech_field.replace(' ', '_').lower()

        # Per-link tech entry (Calliope 0.6 format):
        # links:
        #   A,B:
        #     techs:
        #       my_transmission_tech:
        #         distance: 500
        #         constraints: { energy_cap_max: 2400 }
        # Imported YAML links carry their full per-link tech config (constraints,
        # costs) plus the constraint key the capacity came from (e.g. existing
        # lines use energy_cap_equals, not energy_cap_max).
        entry = json.loads(json.dumps(link.get('linkConfig') or {}))
        cap_key = link.get('capacityKey') or 'energy_cap_max'
        distance = link.get('distance')
        if distance is not None and 'distance' not in entry:
            try:
                entry['distance'] = float(distance)
            except (ValueError, TypeError):
                pass
        capacity = link.get('capacity')
        if capacity is not None:
            try:
                cap = float(capacity)
                if cap > 0:
                    entry.setdefault('constraints', {})[cap_key] = cap
            except (ValueError, TypeError):
                pass

        # Several techs may share one pair (e.g. existing + expandable + gas lines)
        pair = calliope_links.setdefault(f"{from_loc},{to_loc}", {'techs': {}})
        pair['techs'][tech_key] = entry if entry else None
    return calliope_links


# ---------------------------------------------------------------------------
# Imported CSV writer (calliope_yaml source)
# ---------------------------------------------------------------------------

def _write_calliope_yaml_csv_files(model_data, config_dir):
    """
    When a model was imported from a Calliope YAML, its timeSeries list carries
    the original CSV data as row-object arrays (e.g. hydro_reservoirs.csv,
    pv_series.csv, wind_series.csv, regional_demand.csv).  Write each of them
    back to *config_dir* so that `file=xxx.csv` references in techs.yaml /
    locations.yaml resolve correctly when Calliope loads the model.

    Column headers are normalised to lowercase to match the location IDs
    produced by build_locations_config() — Calliope lowercases loc names when
    building its internal MultiIndex.  The companion function
    _normalize_locs_csv_col_refs() updates the `file=csv:col` references in
    the generated locations.yaml to use the same normalised names, keeping
    both sides consistent.
    """
    import csv as _csv_mod

    ts_list = model_data.get('timeSeries') or []
    log(f"  [CSV] Payload timeSeries entries: {len(ts_list)}")
    if not ts_list:
        return

    from engine_common import timeseries_rows

    written = []
    for ts in ts_list:
        columns, data = timeseries_rows(ts)
        file_name = ts.get('fileName') or ts.get('file') or ts.get('name')
        if not file_name or not data or not columns:
            continue
        if not file_name.lower().endswith('.csv'):
            file_name = file_name + '.csv'

        date_col  = ts.get('dateColumn') or (columns[0] if columns else None)
        data_cols = [c for c in columns if c and c != date_col]

        # Normalise column headers so they match the lowercased location IDs
        # produced by build_locations_config().  _normalize_locs_csv_col_refs()
        # will update the file=csv:col references in locs to match.
        norm_header = (
            ([date_col] if date_col else []) +
            [_safe_id(c).lower() for c in data_cols]
        )
        log(f"  [CSV] {file_name}: orig={columns[:4]}… → norm={norm_header[:4]}…")

        out_path = config_dir / file_name
        try:
            with open(str(out_path), 'w', newline='', encoding='utf-8') as _fh:
                writer = _csv_mod.writer(_fh)
                writer.writerow(norm_header)
                for row in data:
                    if isinstance(row, dict):
                        row_vals = (
                            ([row.get(date_col, '')] if date_col else []) +
                            [row.get(c, '') for c in data_cols]
                        )
                    else:
                        row_vals = list(row)
                    writer.writerow(row_vals)
        except Exception as _we:
            log(f"  [CSV] ERROR writing {file_name}: {_we}")
            continue
        written.append(file_name)

    if written:
        log(f"  Written {len(written)} imported CSV file(s) to model_config: {', '.join(written)}")


def _normalize_locs_csv_col_refs(locs):
    """
    Walk the generated locations dict and normalise any explicit column
    specifiers in `resource: file=xxx.csv:OriginalColumn` constraints so they
    match the normalised CSV headers written by _write_calliope_yaml_csv_files.

    Without this step a Chile-style model where the YAML carries
      resource: file=total_demand.csv:Antofagasta
    fails because the CSV column was normalised to `antofagasta` but Calliope
    looks for the literal string `Antofagasta`.

    Only the column part (after the colon) is normalised — the filename is
    left unchanged.  References with no explicit column specifier (e.g.
    `file=regional_demand.csv`) are left untouched since Calliope infers the
    column from the already-normalised location ID in that case.
    """
    log(f"  [norm] Scanning {len(locs)} location(s) for file=csv:col references")
    changed = 0
    for loc_id, loc_data in locs.items():
        if not isinstance(loc_data, dict):
            continue
        for tech_id, tech_data in (loc_data.get('techs') or {}).items():
            if not isinstance(tech_data, dict):
                continue
            constraints = tech_data.get('constraints') or {}
            resource = constraints.get('resource')
            if not isinstance(resource, str) or not resource.startswith('file='):
                continue
            # Format: file=filename.csv:ColumnName
            rest = resource[len('file='):]
            if ':' not in rest:
                continue  # no explicit column specifier — leave as-is
            fname, col = rest.split(':', 1)
            norm_col = _safe_id(col).lower()
            log(f"  [norm]   {loc_id}::{tech_id} resource={resource!r} → col={col!r} norm={norm_col!r}")
            if norm_col != col:
                constraints['resource'] = f'file={fname}:{norm_col}'
                changed += 1
    log(f"  [norm] Normalised {changed} file=csv:col reference(s) in locations config")


# ---------------------------------------------------------------------------
# Demand profile writer (uses per-location demandProfile timeseries data)
# ---------------------------------------------------------------------------

def _write_demand_profiles(locations, locs_cfg, techs, time_start, time_end, config_dir):
    """
    When location objects carry a ``demandProfile.timeseries`` array (as set by
    the frontend when loading a template), write an hourly demand CSV and inject
    per-location resource references into ``locs_cfg`` for every demand tech.

    Returns the set of demand tech IDs that were handled so that
    _write_scalar_demand_timeseries can skip them.
    """
    import itertools
    import pandas as pd

    demand_tech_ids = [
        tid for tid, tdef in techs.items()
        if (tdef.get('essentials') or {}).get('parent') == 'demand'
    ]
    if not demand_tech_ids:
        return set()

    # Collect locations that have actual timeseries data
    profiled = []
    for loc in locations:
        dp = loc.get('demandProfile') or {}
        ts = dp.get('timeseries')
        if ts and len(ts) > 0:
            profiled.append((loc.get('name', ''), ts))

    if not profiled:
        return set()

    try:
        end_inclusive = pd.Timestamp(time_end) + pd.Timedelta(hours=23)
        ts_index = pd.date_range(start=time_start, end=end_inclusive, freq='h')
    except Exception:
        ts_index = pd.date_range(start=time_start, periods=48, freq='h')

    if len(ts_index) == 0:
        ts_index = pd.date_range(start=time_start, periods=48, freq='h')

    # Build demand CSV columns (one per location with profile data)
    csv_data = {}
    for loc_name, ts_vals in profiled:
        col = _safe_id(loc_name).lower()
        # Tile the pattern to cover the full model period, negate for Calliope convention
        vals = list(itertools.islice(itertools.cycle(ts_vals), len(ts_index)))
        csv_data[col] = [-v for v in vals]

    if not csv_data:
        return set()

    import pandas as pd
    df = pd.DataFrame(csv_data, index=ts_index)
    csv_name = 'demand_profiles.csv'
    df.to_csv(config_dir / csv_name)

    handled = set()
    for demand_tid in demand_tech_ids:
        # Remove any global scalar resource — it will be set per-location
        techs[demand_tid].setdefault('constraints', {}).pop('resource', None)
        techs[demand_tid]['constraints']['force_resource'] = True
        handled.add(demand_tid)

        for loc_name, _ in profiled:
            col = _safe_id(loc_name).lower()
            loc_key = _safe_id(loc_name).lower()
            if loc_key not in locs_cfg:
                continue
            loc_techs = locs_cfg[loc_key].setdefault('techs', {})
            if demand_tid not in loc_techs:
                loc_techs[demand_tid] = {}
            if isinstance(loc_techs[demand_tid], dict):
                loc_techs[demand_tid].setdefault('constraints', {})['resource'] = (
                    f'file={csv_name}:{col}'
                )
            else:
                loc_techs[demand_tid] = {'constraints': {'resource': f'file={csv_name}:{col}'}}

    log(f"  Written demand profiles CSV: {csv_name} "
        f"({len(ts_index)} hours, {len(csv_data)} location(s))")
    return handled


# ---------------------------------------------------------------------------
# Timeseries helper
# ---------------------------------------------------------------------------

def _write_scalar_demand_timeseries(techs, locs_cfg, loc_tech_assign,
                                    time_start, time_end, config_dir,
                                    technologies=None):
    """
    Calliope 0.6 requires at least one timeseries in the model.

    For every tech that has a plain numeric ``resource`` constraint (not a
    ``file=...`` string and not ±inf), this function:
      1. Generates a flat hourly CSV with a single column named after the tech.
      2. Removes the scalar ``resource`` from the global tech constraints.
      3. Injects ``resource: file=<csv>:<col>`` into each location's per-tech
         override block in *locs_cfg*, following the Calliope 0.6 convention.

    Returns True if at least one timeseries was generated.

    The CSV is written into *config_dir* next to techs.yaml / locations.yaml.
    """
    import pandas as pd

    # Build a reverse mapping: any raw tech reference → Calliope tid.
    # loc_tech_assign may use 'id' or 'name' fields while techs is keyed
    # by the name-derived calliope id – bridge the gap here.
    raw_to_tid = {}
    for tid in techs:
        raw_to_tid[tid] = tid
    if technologies:
        for tech in technologies:
            cid = _tech_id(tech)
            raw_to_tid[tech.get('id', cid)] = cid
            raw_to_tid[tech.get('name', cid)] = cid
            raw_to_tid[(tech.get('name', '') or '').replace(' ', '_').lower()] = cid

    # Calliope subset_time end is day-inclusive, so cover through 23:00 of
    # time_end to ensure the CSV spans the full requested period.
    try:
        end_inclusive = pd.Timestamp(time_end) + pd.Timedelta(hours=23)
        ts_index = pd.date_range(start=time_start, end=end_inclusive, freq='h')
    except Exception:
        ts_index = pd.date_range(start=time_start, periods=48, freq='h')

    if len(ts_index) == 0:
        ts_index = pd.date_range(start=time_start, periods=48, freq='h')

    generated = False

    for tid, tdef in techs.items():
        constraints = tdef.get('constraints') or {}
        resource_val = constraints.get('resource')

        # Only act on scalar numeric resources
        if resource_val is None:
            continue
        if isinstance(resource_val, str) and resource_val.startswith('file='):
            continue
        if isinstance(resource_val, float) and (
                resource_val == float('inf') or resource_val == float('-inf')):
            continue
        if isinstance(resource_val, str) and resource_val.lower() in ('.inf', '-.inf', 'inf'):
            continue

        try:
            scalar = float(resource_val)
        except (TypeError, ValueError):
            continue  # leave as-is

        # Write a single-column CSV;  column name = tech id (simple, unambiguous)
        col_name = tid
        csv_name = f"{tid}_resource.csv"
        df = pd.DataFrame({col_name: [scalar] * len(ts_index)}, index=ts_index)
        df.to_csv(config_dir / csv_name)

        resource_ref = f'file={csv_name}:{col_name}'

        # Remove the scalar resource from the global tech definition –
        # it will be set per-location instead (Calliope 0.6 best practice).
        del constraints['resource']

        # Inject resource override into every location that uses this tech.
        # Match by any raw form (id, name, calliope-normalised id).
        injected_count = 0
        for loc_id, assigned in loc_tech_assign.items():
            loc_key = loc_id.replace(' ', '_').lower()
            if loc_key not in locs_cfg:
                continue
            loc_has_tech = any(
                raw_to_tid.get(ref, ref.replace(' ', '_').lower()) == tid
                for ref in assigned
            )
            if not loc_has_tech:
                continue
            loc_techs = locs_cfg[loc_key].setdefault('techs', {})
            t_entry = loc_techs.get(tid)
            existing_res = (t_entry or {}).get('constraints', {}).get('resource', '')
            if isinstance(existing_res, str) and existing_res.startswith('file='):
                injected_count += 1  # already has a file= resource — keep it
                continue
            if t_entry is None:
                loc_techs[tid] = {}
            if isinstance(loc_techs.get(tid), dict):
                loc_techs[tid].setdefault('constraints', {})['resource'] = resource_ref
            else:
                loc_techs[tid] = {'constraints': {'resource': resource_ref}}
            injected_count += 1

        # Fallback: when locationTechAssignments is empty (template models), scan
        # locs_cfg directly for locations that already list this tech.
        if injected_count == 0:
            for loc_block in locs_cfg.values():
                if tid in (loc_block.get('techs') or {}):
                    t_slot = loc_block['techs'][tid]
                    # Never overwrite an existing per-location file= resource reference —
                    # those are original timeseries from the imported model and must be kept.
                    existing_res = (t_slot or {}).get('constraints', {}).get('resource', '')
                    if isinstance(existing_res, str) and existing_res.startswith('file='):
                        injected_count += 1  # count as handled, don't overwrite
                        continue
                    if t_slot is None:
                        loc_block['techs'][tid] = {'constraints': {'resource': resource_ref}}
                    elif isinstance(t_slot, dict):
                        t_slot.setdefault('constraints', {})['resource'] = resource_ref
                    injected_count += 1

        generated = True
        log(f"  Generated timeseries CSV for '{tid}': {csv_name} "
            f"({len(ts_index)} hours, injected into {injected_count} location(s))")

    # If nothing was generated, create a minimal dummy timeseries so Calliope
    # doesn't complain – attach it to the first demand tech.
    # ...but never when the model already references timeseries files: the dummy is set on the
    # first demand tech's *global* resource and would overwrite its real `file=` demand.
    def _has_file_resource(cfg):
        return isinstance(cfg, dict) and isinstance((cfg.get('constraints') or {}).get('resource'), str)             and cfg['constraints']['resource'].startswith('file=')
    has_file_refs = any(_has_file_resource(t) for t in techs.values()) or any(
        _has_file_resource(tc) for lb in locs_cfg.values() for tc in (lb.get('techs') or {}).values())
    if not generated and not has_file_refs:
        demand_tech = next(
            (tid for tid, tdef in techs.items()
             if (tdef.get('essentials') or {}).get('parent') == 'demand'),
            next(iter(techs), None)
        )
        if demand_tech:
            col_name = demand_tech
            csv_name = f"{demand_tech}_resource.csv"
            df = pd.DataFrame({col_name: [-100.0] * len(ts_index)}, index=ts_index)
            df.to_csv(config_dir / csv_name)
            resource_ref = f'file={csv_name}:{col_name}'
            # Set at the global tech level as fallback
            techs[demand_tech].setdefault('constraints', {})['resource'] = resource_ref
            generated = True
            log(f"  Generated fallback timeseries CSV: {csv_name}")

    return generated


# ---------------------------------------------------------------------------
# Missing file= CSV safety net
# ---------------------------------------------------------------------------

def _ensure_missing_file_csvs(techs, locs, time_start, time_end, config_dir, overrides=None):
    """
    Safety-net step: after all CSV-writing passes, scan techs and locs for any
    remaining 'file=xxx.csv' references that are still absent from config_dir
    and write them from one of two sources::

    1. Local template filesystem — searches ``public/templates/*/timeseries_data/``
       next to this file.  Copies the original CSV (accurate data).
    2. Constant-value placeholder (0.5) — ensures Calliope can at least load and
       run the model.  Results will differ from historical resource profiles.

    This handles the common case where the browser's timeSeries state was lost
    (page reload, model re-selection, backend sync) so the payload arrived empty.

    Files referenced only by *overrides* (e.g. a scenario's demand_2050_eff.csv)
    are copied from templates too, but never replaced by a placeholder — a missing
    scenario file must fail loudly rather than run on constant data.
    """
    import pandas as pd

    def _extract_file_refs(obj):
        """Return {filename: set(col_hints)} for all 'file=...' values in obj."""
        refs = {}
        if isinstance(obj, dict):
            for v in obj.values():
                if isinstance(v, str) and v.startswith('file='):
                    rest = v[5:]
                    colon = rest.find(':')
                    fname = rest[:colon].strip() if colon >= 0 else rest.strip()
                    col   = rest[colon + 1:].strip() if colon >= 0 else None
                    if fname:
                        refs.setdefault(fname, set())
                        if col:
                            refs[fname].add(col)
                elif isinstance(v, (dict, list)):
                    for fn, cols in _extract_file_refs(v).items():
                        refs.setdefault(fn, set()).update(cols)
        elif isinstance(obj, list):
            for item in obj:
                for fn, cols in _extract_file_refs(item).items():
                    refs.setdefault(fn, set()).update(cols)
        return refs

    # Files referenced globally in techs → all locations may use them
    global_refs = _extract_file_refs(techs)

    # Files referenced per-location → track which locations + col hints
    loc_col_hints = {}   # fname -> set of explicit column hints
    loc_to_locs   = {}   # fname -> set of location names
    for loc_name, loc_data in locs.items():
        if not isinstance(loc_data, dict):
            continue
        for fname, cols in _extract_file_refs(loc_data.get('techs') or {}).items():
            loc_col_hints.setdefault(fname, set()).update(cols)
            loc_to_locs.setdefault(fname, set()).add(loc_name)

    all_refs = dict(global_refs)
    for fname, cols in loc_col_hints.items():
        all_refs.setdefault(fname, set()).update(cols)
    override_only = set(_extract_file_refs(overrides or {})) - set(all_refs)
    for fname in override_only:
        all_refs[fname] = set()

    if not all_refs:
        return

    missing = {f: c for f, c in all_refs.items() if not (config_dir / f).exists()}
    if not missing:
        return

    # ── Strategy 1: copy from local templates directory ──────────────────────
    # In packaged Electron builds the templates are in $TEMPO_TEMPLATES_PATH
    # (set by main.cjs); fall back to the dev-tree location.
    import os as _os
    _here = Path(__file__).parent           # python/
    _env_path = _os.environ.get('TEMPO_TEMPLATES_PATH', '')
    templates_root = Path(_env_path) if _env_path else (_here.parent / 'public' / 'templates')
    still_missing = {}

    if templates_root.exists():
        for fname in list(missing):
            found = False
            for tmpl_dir in templates_root.iterdir():
                if not tmpl_dir.is_dir():
                    continue
                # Use recursive glob to find the CSV anywhere inside the template tree.
                # This handles both Italian_model/timeseries_data/ and
                # uk-calliope-master/uk-calliope-master/data/ structures.
                candidates = list(tmpl_dir.rglob(fname))
                if candidates:
                    import shutil as _shutil
                    _shutil.copy2(str(candidates[0]), str(config_dir / fname))
                    # Normalize column headers to lowercase so they match the
                    # location IDs in the generated locations.yaml (which are
                    # also lowercased).  The original template CSVs use
                    # uppercase headers (NORD, CNOR, R1, etc.).
                    # Use the csv module directly to avoid pandas index parsing
                    # issues that would silently leave headers uppercase.
                    try:
                        import csv as _csv_mod
                        _rows_tmp = []
                        with open(str(config_dir / fname), newline='', encoding='utf-8-sig') as _fh_r:
                            for _ri, _row in enumerate(_csv_mod.reader(_fh_r)):
                                if _ri == 0 and len(_row) > 1:
                                    # Skip column 0 (datetime/index column) to
                                    # avoid mangling timestamp strings.
                                    _row = [_row[0]] + [_safe_id(c).lower() for c in _row[1:]]
                                _rows_tmp.append(_row)
                        with open(str(config_dir / fname), 'w', newline='', encoding='utf-8') as _fh_w:
                            _csv_mod.writer(_fh_w).writerows(_rows_tmp)
                        log(f"  Normalized CSV column headers for {fname}")
                    except Exception as _csv_err:
                        log(f"  Warning: could not normalise CSV headers for {fname}: {_csv_err}")
                    log(f"  Copied original CSV from template: {fname}")
                    found = True
                if found:
                    break
            if not found:
                still_missing[fname] = missing[fname]
    else:
        still_missing = missing

    for fname in override_only & set(still_missing):
        log(f"  Warning: {fname} (used by an override/scenario) was not found — runs using it will fail")
        del still_missing[fname]
    if not still_missing:
        return

    # ── Strategy 2: constant-value placeholder CSV ───────────────────────────
    # Detect which CSV filenames are referenced by demand techs so we can give
    # them negative placeholder values (Calliope requires demand resource < 0).
    demand_csv_fnames = set()
    for tid, tconf in techs.items():
        parent = (tconf.get('essentials') or {}).get('parent', '')
        if parent in ('demand', 'unmet_demand'):
            res = (tconf.get('constraints') or {}).get('resource', '')
            if isinstance(res, str) and res.startswith('file='):
                csv_part = res.replace('file=', '').split(':')[0].strip()
                demand_csv_fnames.add(csv_part)
    # Also catch location-level overrides
    for loc_data in locs.values():
        if not isinstance(loc_data, dict):
            continue
        for ltid, lt_data in (loc_data.get('techs') or {}).items():
            if (techs.get(ltid, {}).get('essentials') or {}).get('parent', '') in ('demand', 'unmet_demand'):
                res = (lt_data.get('constraints') or {}).get('resource', '')
                if isinstance(res, str) and res.startswith('file='):
                    csv_part = res.replace('file=', '').split(':')[0].strip()
                    demand_csv_fnames.add(csv_part)
    try:
        end_inclusive = pd.Timestamp(time_end) + pd.Timedelta(hours=23)
        ts_index = pd.date_range(start=time_start, end=end_inclusive, freq='h')
    except Exception:
        ts_index = pd.date_range(start=time_start, periods=48, freq='h')

    all_loc_names = sorted(locs.keys())
    for fname, col_hints in still_missing.items():
        # Column priority: explicit hints → per-location names → all locations
        if col_hints:
            columns = sorted(col_hints)
        elif fname in loc_to_locs:
            columns = sorted(loc_to_locs[fname])
        else:
            columns = all_loc_names
        if not columns:
            columns = ['value']

        fill_value = -1.0 if fname in demand_csv_fnames else 0.5
        df = pd.DataFrame(fill_value, index=ts_index, columns=columns)
        df.index.name = ''
        df.to_csv(config_dir / fname)
        log(f"  [FALLBACK] Placeholder CSV written (constant {fill_value}) for: {fname}")

    log("  [FALLBACK] Placeholder CSVs use constant values — results are approximate.")


def _referenced_csv_files(*configs):
    """Names of the CSV files that `file=name.csv[:col]` values anywhere in *configs* use."""
    names = set()

    def _walk(obj):
        if isinstance(obj, dict):
            for v in obj.values():
                _walk(v)
        elif isinstance(obj, list):
            for v in obj:
                _walk(v)
        elif isinstance(obj, str) and obj.startswith('file='):
            name = obj[5:].split(':', 1)[0].strip()
            if name:
                names.add(name)

    for cfg in configs:
        _walk(cfg)
    return names


def _data_time_range(config_dir, csv_names=None):
    """
    Scan the timeseries CSVs written into *config_dir* and return
    ``(min_ts, max_ts, freq)`` — the tightest common datetime window plus the
    inferred timestep — or ``(None, None, None)`` if none parse.

    Calliope requires the requested subset_time to lie within *every* timeseries'
    index, so the valid window is the intersection across all CSVs:
    the latest first-timestamp and the earliest last-timestamp. ``freq`` is the
    median spacing of the longest series, used to align the subset to whole days.
    *csv_names* limits the scan to the files the model references: Calliope only
    loads those, and an unused CSV covering another year would empty the window.
    """
    import pandas as pd
    firsts, lasts = [], []
    best_ts = None  # longest parsed series — used to infer the timestep
    for csv_path in Path(config_dir).glob('*.csv'):
        if csv_names is not None and csv_path.name not in csv_names:
            continue
        try:
            col = pd.read_csv(csv_path, usecols=[0]).iloc[:, 0]
            ts = pd.to_datetime(col, errors='coerce').dropna()
            if len(ts):
                firsts.append(ts.min())
                lasts.append(ts.max())
                if best_ts is None or len(ts) > len(best_ts):
                    best_ts = ts
        except Exception:
            continue
    if not firsts:
        return None, None, None
    freq = None
    if best_ts is not None and len(best_ts) >= 2:
        diffs = best_ts.sort_values().diff().dropna()
        if len(diffs):
            freq = diffs.median()
    return max(firsts), min(lasts), freq


def _unmet_demand_results(ds):
    """Frozen-contract unmet-demand keys from Calliope's ensure_feasibility slack.

    Calliope 0.6.8 adds `unmet_demand` as a variable over (loc_carriers, timesteps),
    not as a tech, and postprocessing folds `unused_supply` (<= 0) into it, so only
    the positive part is unmet demand. Returns {} when nothing is unmet."""
    import numpy as np
    if 'unmet_demand' not in getattr(ds, 'data_vars', {}):
        return {}
    da = ds['unmet_demand']
    if 'loc_carriers' not in da.dims:
        return {}
    da = da.transpose('loc_carriers', 'timesteps')
    vals = np.maximum(np.nan_to_num(da.values.astype(float)), 0.0)
    total = float(vals.sum())
    if total <= 1e-6:
        return {}
    by_loc = {}
    for lc, row in zip(da['loc_carriers'].values, vals):
        loc = str(lc).split('::')[0]
        by_loc[loc] = by_loc.get(loc, 0.0) + float(row.sum())
    return {
        'unmet_demand_timeseries': [round(float(v), 3) for v in vals.sum(axis=0)],
        'unmet_demand_by_location': {k: round(v, 3) for k, v in by_loc.items() if v > 1e-3},
        'total_unmet_demand_mwh': round(total, 3),
    }


# ---------------------------------------------------------------------------
# Main run logic
# ---------------------------------------------------------------------------

def run_model(model_data, work_dir, log_fn=None):
    """
    Build, run, and return results from a Calliope model.

    Parameters
    ----------
    model_data : dict  – model payload from the frontend
    work_dir   : str   – writable temporary directory for YAML/CSV files
    log_fn     : callable | None – optional callback(str) for log lines.
                 When set (e.g. from the web service), log lines are passed
                 to the callback instead of printed to stdout.
    """
    _thread_local.log_fn = log_fn
    try:
        # Only critical issues (nothing to build, broken keys) stop the run; the rest is the user's call,
        # logged as [issue:<code>] lines and returned as `issues` like every other engine.
        import engine_diagnostics
        assessment = engine_diagnostics.raise_if_blocked(model_data, 'calliope')
        for line in engine_diagnostics.assessment_lines(assessment):
            if line.startswith('[issue:'):
                log(f"  {line}")
        result = _run_model_impl(model_data, work_dir)
        if isinstance(result, dict):
            result['issues'] = engine_diagnostics.run_issues(assessment)
        return result
    finally:
        _thread_local.log_fn = None


def _run_model_impl(model_data, work_dir):
    """Internal implementation – call run_model() instead."""
    # ── Pandas 2.0 compatibility patch ──────────────────────────────────────
    # Calliope 0.6.8 calls  series.str.rsplit(pat, n, expand)  with all three
    # args positional.  Pandas 2.0 made `expand` keyword-only, raising:
    #   "StringMethods.rsplit() takes from 1 to 2 positional arguments but 3 were given"
    # We patch the method before importing calliope so the fix is transparent.
    try:
        import pandas as _pd
        _str_rsplit_orig = _pd.core.strings.accessor.StringMethods.rsplit
        def _str_rsplit_compat(self, pat=None, n=-1, expand=False):
            return _str_rsplit_orig(self, pat=pat, n=n, expand=expand)
        _pd.core.strings.accessor.StringMethods.rsplit = _str_rsplit_compat
    except Exception:
        pass  # pandas not yet importable or already compatible — skip

    # ── Pandas 3.0 compatibility: negative integer indexing removed ──────────
    # calliope/preprocess/time.py line 183: time_delta[-1] = time_delta[-2]
    # pandas 3.0 removed Series.__getitem__ with negative integers; use .iloc.
    try:
        import calliope.preprocess.time as _ctime
        import inspect as _inspect, textwrap as _textwrap
        _src = _inspect.getsource(_ctime.add_time_dimension)
        if 'time_delta[-1] = time_delta[-2]' in _src:
            import types as _types
            _fixed_src = _src.replace(
                'time_delta[-1] = time_delta[-2]',
                'time_delta.iloc[-1] = time_delta.iloc[-2]'
            )
            _fixed_src = _textwrap.dedent(_fixed_src)
            _ns = {**vars(_ctime)}
            exec(compile(_fixed_src, '<patch>', 'exec'), _ns)
            _ctime.add_time_dimension = _ns['add_time_dimension']
    except Exception:
        pass  # if source patching fails, the venv file edit already covers it
    # ────────────────────────────────────────────────────────────────────────
    import calliope  # noqa – must run inside the calliope conda environment  # type: ignore

    # ── Calliope pyomo NaT compatibility patch ───────────────────────────────
    # calliope.backend.pyomo.util.string_to_datetime uses:
    #   model_data[var].fillna(pd.NaT).astype("datetime64[ns]")
    # With numpy 1.20 / xarray 0.20, xarray internally calls np.dtype(pd.NaT)
    # to determine the fill dtype, which raises:
    #   "Cannot interpret 'NaT' as a data type"
    # Fix: replace pd.NaT with np.datetime64('NaT') in the fill value.
    # string_to_datetime is imported by name into interface.py and model.py,
    # so we must patch all three modules.
    try:
        import numpy as _np
        import calliope.backend.pyomo.util as _cpu
        import calliope.backend.pyomo.model as _cpm
        import calliope.backend.pyomo.interface as _cpi
        def _string_to_datetime_compat(backend_model, model_data):
            for attr, set_name in backend_model.__calliope_datetime_data:
                if attr == 'coords' and set_name in model_data:
                    model_data.coords[set_name] = model_data[set_name].astype('datetime64[ns]')
                elif set_name in model_data:
                    model_data[set_name] = (
                        model_data[set_name]
                        .fillna(_np.datetime64('NaT'))
                        .astype('datetime64[ns]')
                    )
            return model_data
        _cpu.string_to_datetime = _string_to_datetime_compat
        _cpm.string_to_datetime = _string_to_datetime_compat
        _cpi.string_to_datetime = _string_to_datetime_compat
    except Exception:
        pass  # calliope.backend.pyomo not available — skip

    # ── APPSI solver_io + warmstart compatibility patch ──────────────────────
    # calliope 0.6.8 / Pyomo 6.4+ incompatibilities in solve_model():
    #
    #   1. SolverFactory('appsi_highs', solver_io=None) — APPSI __init__ rejects
    #      solver_io as a keyword arg, causing Pyomo to return UnknownSolver.
    #      Fix: patch the SolverFactory *name* in calliope's model module so
    #      solver_io is stripped before the APPSI constructor is called.
    #
    #   2. opt.solve(backend_model, warmstart=...) — APPSI solve() rejects warmstart.
    #      calliope only strips it when solver in ["glpk","cbc"], missing appsi_highs.
    #      Fix: patch solve_model to drop warmstart from solve_kwargs for APPSI.
    #
    #   3. LegacySolver (APPSI) has no .name or .type attributes; calliope 0.6.8
    #      accesses both directly.  Patch LegacySolverInterface at class level so
    #      every instance — regardless of how it is created — sees '' for both.
    #
    # All patches guard against double-application across multiple model runs.
    try:
        from pyomo.contrib.appsi.base import LegacySolverInterface as _LSI
        if not hasattr(_LSI, 'name'):
            try:
                _LSI.name = ''
            except Exception:
                pass
        if not hasattr(_LSI, 'type'):
            try:
                _LSI.type = ''
            except Exception:
                pass
    except Exception:
        pass  # pyomo.contrib.appsi not available — skip

    try:
        import calliope.backend.pyomo.model as _cpm
        _APPSI_SOLVERS = frozenset(('appsi_highs', 'highs_direct'))

        # ── Patch 1: SolverFactory — strip solver_io; inject .name/.type ──────
        # APPSI LegacySolver (Pyomo 6.4+) lacks .name and .type attributes that
        # calliope 0.6.8 accesses directly.  We inject them at CREATION TIME so
        # every code path (including inside opt.solve() itself) sees them.
        if not getattr(_cpm.SolverFactory, '_appsi_patched', False):
            _orig_sf = _cpm.SolverFactory

            def _appsi_aware_solver_factory(solver_name, **kwargs):
                if solver_name in _APPSI_SOLVERS:
                    kwargs.pop('solver_io', None)
                _s = _orig_sf(solver_name, **kwargs)
                if solver_name in _APPSI_SOLVERS and _s is not None:
                    if not hasattr(_s, 'name'):
                        try:
                            _s.name = ''
                        except Exception:
                            pass
                    if not hasattr(_s, 'type'):
                        try:
                            _s.type = ''
                        except Exception:
                            pass
                return _s

            _appsi_aware_solver_factory._appsi_patched = True
            _cpm.SolverFactory = _appsi_aware_solver_factory

        # ── Patch 2: solve_model — strip warmstart for APPSI; re-inject attrs ──
        # Belt-and-suspenders: also inject .name/.type after solve_model returns
        # in case the opt was re-created internally (e.g. persistent solver path).
        if not getattr(_cpm.solve_model, '_appsi_patched', False):
            _orig_solve_model = _cpm.solve_model

            def _appsi_aware_solve_model(
                backend_model,
                solver,
                solver_io=None,
                solver_options=None,
                save_logs=False,
                opt=None,
                **solve_kwargs,
            ):
                if solver in _APPSI_SOLVERS:
                    solve_kwargs.pop('warmstart', None)
                result = _orig_solve_model(
                    backend_model,
                    solver,
                    solver_io=solver_io,
                    solver_options=solver_options,
                    save_logs=save_logs,
                    opt=opt,
                    **solve_kwargs,
                )
                # result is (results, opt) — 2-tuple.  Re-inject .name/.type on
                # the returned opt in case it was replaced during the solve.
                if isinstance(result, tuple) and len(result) >= 2:
                    _opt_out = result[1]
                    if _opt_out is not None and not hasattr(_opt_out, 'name'):
                        try:
                            _opt_out.name = ''
                        except Exception:
                            pass
                    if _opt_out is not None and not hasattr(_opt_out, 'type'):
                        try:
                            _opt_out.type = ''
                        except Exception:
                            pass
                return result

            _appsi_aware_solve_model._appsi_patched = True
            _cpm.solve_model = _appsi_aware_solve_model
    except Exception:
        pass  # calliope.backend.pyomo.model not available — skip
    # ────────────────────────────────────────────────────────────────────────

    # ── get_var Pyomo 6.4+ index_set name compatibility patch ────────────────
    # calliope 0.6.8 uses this logic to determine dim names for each variable:
    #   if var + "_index" == index_set().name: dims = [s.name for s in subsets()]
    #   else: dims = [index_set().name]   <-- Pyomo 6.2 assumption
    # In Pyomo 6.4+, multi-dimensional index sets are named 'SetProduct_OrderedSet'
    # (an internal name) instead of var + "_index".  The else-branch then uses
    # 'SetProduct_OrderedSet' as the single dim name, which leaks into DataArray
    # coordinates and breaks postprocess/results.py lookups.
    # Fix: replace the dims logic so that when index_set().name is NOT the
    # calliope-expected name, we always fall back to the subsets, which still
    # carry the correct calliope set names ('loc_tech_carriers_prod', 'timesteps',…).
    try:
        import calliope.backend.pyomo.util as _cpu
        import calliope.backend.pyomo.model as _cpm_gv
        if not getattr(_cpu.get_var, '_dims_patched', False):
            _orig_get_var = _cpu.get_var

            def _get_var_safe(backend_model, var, dims=None, sparse=False, expr=False):
                if not dims:
                    try:
                        var_container = getattr(backend_model, var)
                        idx_set = var_container.index_set()
                        idx_name = idx_set.name
                        if var + '_index' == idx_name:
                            # Original calliope 0.6.8 / Pyomo 6.2 path
                            dims = [s.name for s in idx_set.subsets()]
                        else:
                            # Pyomo 6.4+: always try subsets; fall back to the
                            # set name only when there's exactly one subset.
                            try:
                                subs = list(idx_set.subsets())
                                dims = [s.name for s in subs] if len(subs) > 0 else [idx_name]
                            except Exception:
                                dims = [idx_name]
                    except Exception:
                        pass  # let original handle it
                return _orig_get_var(backend_model, var, dims=dims, sparse=sparse, expr=expr)

            _get_var_safe._dims_patched = True
            _cpu.get_var = _get_var_safe
            if getattr(_cpm_gv, 'get_var', None) is _orig_get_var:
                _cpm_gv.get_var = _get_var_safe
    except Exception:
        pass  # calliope.backend.pyomo.util not available — skip
    # ────────────────────────────────────────────────────────────────────────

    # ── Calliope split_loc_techs MultiIndex robustness patch ────────────────
    # split_loc_techs is imported *by name* in 5 separate modules — patch all.
    try:
        import calliope.core.util.dataset as _cds
        if not getattr(_cds.split_loc_techs, '_safe_patched', False):
            _split_orig = _cds.split_loc_techs
            def _split_loc_techs_safe(data_var, return_as='DataArray'):
                loc_tech_dim = [i for i in data_var.dims if 'loc_tech' in i]
                if not loc_tech_dim:
                    loc_tech_dim = [i for i in data_var.dims if 'loc_carrier' in i]
                if loc_tech_dim:
                    _possible = ['loc', 'tech', 'carrier']
                    dim        = loc_tech_dim[0]
                    expected   = len([i for i in _possible if i in dim])
                    if expected > 0:
                        idx_vals   = data_var[dim].to_index()
                        index_list = idx_vals.str.split('::').tolist()
                        if any(len(t) != expected for t in index_list):
                            fixed = []
                            for t in index_list:
                                if len(t) == expected:
                                    fixed.append(t)
                                elif len(t) > expected:
                                    fixed.append(t[:expected])
                                else:
                                    fixed.append(t + ['unknown'] * (expected - len(t)))
                            safe_vals = ['::'.join(t) for t in fixed]
                            data_var  = data_var.assign_coords({dim: safe_vals})
                return _split_orig(data_var, return_as)
            _split_loc_techs_safe._safe_patched = True
            _cds.split_loc_techs = _split_loc_techs_safe
            import importlib as _il
            for _modname in (
                'calliope.core.io',
                'calliope.backend.run',
                'calliope.core.model',
                'calliope.postprocess.results',
                'calliope.time.masks',
            ):
                try:
                    _m = _il.import_module(_modname)
                    if getattr(_m, 'split_loc_techs', None) is _split_orig:
                        _m.split_loc_techs = _split_loc_techs_safe
                except Exception:
                    pass
    except Exception:
        pass  # calliope not importable or already patched
    # ────────────────────────────────────────────────────────────────────────

    # Inject bundled CBC so Pyomo can find it without a system-wide install
    _setup_bundled_solver()

    model_name = model_data.get('name', 'Model')
    locations = model_data.get('locations', [])
    links = model_data.get('links', [])
    technologies = model_data.get('technologies', [])
    loc_tech_assign = model_data.get('locationTechAssignments', {})
    parameters = model_data.get('parameters') or []
    solver = model_data.get('solver') or 'highs'  # None/'' from DB → default to 'highs'
    # Normalise 'highs' → 'appsi_highs': HiGHS is installed as the Python package
    # highspy, not as a standalone binary.  'appsi_highs' is the correct Pyomo solver
    # name for the highspy-backed APPSI interface (shutil.which('highs') always fails).
    if solver == 'highs':
        solver = 'appsi_highs'
    overrides = model_data.get('overrides') or {}
    scenarios = model_data.get('scenarios') or {}
    scenario_to_run = model_data.get('scenario')  # name of scenario to activate at runtime
    override_to_run = model_data.get('override')  # name of override to activate at runtime
    model_config_payload = model_data.get('modelConfig') or {}  # from Run.jsx UI
    log(f"  [CONFIG] mode={model_config_payload.get('mode')!r}  solver={model_data.get('solver')!r}")

    # ------------------------------------------------------------------
    # Solver availability check — fall back gracefully when the requested
    # solver is not available.
    # ------------------------------------------------------------------
    import shutil as _shutil

    # Binary-based solvers: presence checked via shutil.which.
    # Note: 'highs' is not listed here — HiGHS is a Python package (highspy)
    # and is always checked via _pyomo_solver_ok('appsi_highs') instead.
    _SOLVER_BINARIES = {
        'cbc':    ['cbc', 'cbc.exe'],
        'glpk':   ['glpsol'],
        'gurobi': ['gurobi_cl', 'gurobi'],
        'cplex':  ['cplex'],
    }
    # Commercial solvers - for these we do an extra license/functional check
    # to avoid selecting a solver that is on PATH but has no valid license.
    _COMMERCIAL_SOLVERS = frozenset(('gurobi', 'cplex'))

    def _commercial_solver_licensed(name):
        """Quick sanity-check that a commercial solver binary actually responds
        without a licence error.  Returns False on any doubt."""
        import subprocess as _sp
        binary = (_SOLVER_BINARIES.get(name) or [name])[0]
        try:
            r = _sp.run([binary, '--version'], capture_output=True, text=True, timeout=8)
            out = (r.stdout + r.stderr).lower()
            # Gurobi/CPLEX print 'error' or 'license' when unlicensed
            if 'error' in out and ('license' in out or 'no license' in out or '10009' in out):
                return False
            return r.returncode == 0
        except Exception:
            return False

    def _pyomo_solver_ok(name):
        """Return True only when Pyomo APPSI solver is registered AND available.
        Must import pyomo.environ first to trigger plugin registration.
        Must call s.available() — type check alone is NOT sufficient.

        Critical for appsi_highs / highs_direct: Pyomo's APPSI framework
        registers an AppsiHighs object even when the 'highspy' Python package
        is not installed, and some Pyomo versions return available()=True
        spuriously.  We guard against this by verifying the package is
        importable before trusting the Pyomo availability check."""
        try:
            # For HiGHS-backed solvers, confirm the Python package is present
            # BEFORE asking Pyomo — avoids a false positive on environments
            # where Pyomo is installed but highspy is not (e.g. Python 3.8
            # containers where no highspy wheel exists).
            if name in ('appsi_highs', 'highs_direct'):
                try:
                    import highspy  # noqa
                except ImportError:
                    return False
            import pyomo.environ  # noqa — registers all solver plugins
            from pyomo.opt import SolverFactory as _SF
            s = _SF(name)
            if type(s).__name__ == 'UnknownSolver':
                return False
            # available() returns True/False or the string 'NotFound'
            try:
                avail = s.available(exception_flag=False)
            except TypeError:
                avail = s.available()  # older Pyomo API without exception_flag
            return avail is True
        except Exception:
            return False

    def _solver_available(name):
        # APPSI/plugin solvers: use Pyomo's own readiness test
        if name in ('highs_direct', 'appsi_highs'):
            return _pyomo_solver_ok(name)
        # Commercial solvers: binary must exist AND respond without licence error
        if name in _COMMERCIAL_SOLVERS:
            return bool(_shutil.which((_SOLVER_BINARIES.get(name) or [name])[0])) \
                   and _commercial_solver_licensed(name)
        for binary in (_SOLVER_BINARIES.get(name) or [name]):
            if _shutil.which(binary):
                return True
        return False

    if not _solver_available(solver):
        # Free-solver fallback chain only — never auto-fall back to commercial
        # solvers (Gurobi/CPLEX) that may be on PATH but unlicensed.
        fallbacks = ['highs_direct', 'appsi_highs', 'cbc', 'glpk']
        original = solver
        solver = next((s for s in fallbacks if _solver_available(s)), None)
        if solver is None:
            raise RuntimeError(
                f"No solver available (requested: '{original}'). "
                "Open TEMPO's setup screen and install CBC, or run "
                "scripts/download_cbc.ps1 to download the CBC solver binary."
            )
        log(f"  WARNING: solver '{original}' not available — falling back to '{solver}'")

    # ------------------------------------------------------------------
    # CBC smoke-test: verify the binary actually starts up.
    # shutil.which() only confirms the file exists; it cannot detect missing
    # MSVC DLL dependencies (VC++ Redistributable) or wrong architecture.
    # Running `cbc --version` is the cheapest reliable test.
    # ------------------------------------------------------------------
    if solver == 'cbc':
        import subprocess as _sp
        _cbc_bin = _shutil.which('cbc') or _shutil.which('cbc.exe') or 'cbc'
        _cbc_ok = False
        _cbc_fail_msg = None
        try:
            _sp_kwargs = dict(capture_output=True, text=False, timeout=15)
            # Suppress Windows Error Reporting dialog boxes for missing-DLL crashes
            if sys.platform == 'win32':
                _sp_kwargs['creationflags'] = 0x08000000  # CREATE_NO_WINDOW
            _r = _sp.run([_cbc_bin, '--version'], **_sp_kwargs)
            _out = (_r.stdout + _r.stderr).decode('utf-8', errors='replace').strip()
            if _r.returncode == 0 or 'cbc' in _out.lower() or 'coin' in _out.lower():
                log(f"  CBC smoke-test passed: {_out.splitlines()[0] if _out else 'OK'}")
                _cbc_ok = True
            else:
                _cbc_fail_msg = (
                    f"CBC binary at '{_cbc_bin}' failed to start (exit {_r.returncode}). "
                    "This usually means the Microsoft Visual C++ 2022 Redistributable "
                    "is not installed. Fix: install VC++ Redistributable from Microsoft, "
                    "then re-download CBC via Settings → Python Environment."
                )
                log(f"  WARNING: {_cbc_fail_msg}")
        except FileNotFoundError:
            _cbc_fail_msg = (
                f"CBC binary '{_cbc_bin}' not found after PATH setup. "
                "Re-run the TEMPO Setup wizard to download CBC."
            )
            log(f"  WARNING: {_cbc_fail_msg}")
        except Exception as _e:
            _cbc_fail_msg = f"CBC smoke-test error: {_e}"
            log(f"  WARNING: {_cbc_fail_msg}")

        if not _cbc_ok:
            # CBC is broken — try to fall back to another solver.
            # Use the same _solver_available() / _pyomo_solver_ok() that is used for
            # the initial solver selection.  This is safe for HiGHS: unlike CBC
            # (a Win32 binary with MSVC dependencies), highspy is a self-contained
            # Python wheel.  _pyomo_solver_ok() catches all Python-level exceptions
            # and does a real availability check (not just find_spec).
            _cbc_fallbacks = ['highs_direct', 'appsi_highs', 'glpk']
            _fb = next((s for s in _cbc_fallbacks if _solver_available(s)), None)
            if _fb:
                log(f"  Falling back to '{_fb}' solver because CBC could not start.")
                solver = _fb
            else:
                raise RuntimeError(
                    f"{_cbc_fail_msg}\n\n"
                    "No fallback solver (HiGHS, GLPK) is available either.\n"
                    "Reinstall the Python environment from TEMPO Settings to get a\n"
                    "working HiGHS solver, or install the Microsoft Visual C++ 2022\n"
                    "Redistributable to fix CBC."
                )

    log(f"Building model '{model_name}'")
    log(f"  Locations: {len(locations)}  Technologies: {len(technologies)}  Links: {len(links)}")

    # ------------------------------------------------------------------
    # Phase 0: Enrich technology parameters from OEO API (if available)
    # ------------------------------------------------------------------
    technologies = enrich_technologies_from_oeo_api(technologies)

    config_dir = Path(work_dir) / 'model_config'
    config_dir.mkdir(exist_ok=True)

    # ------------------------------------------------------------------
    # Determine time range from parameters list
    # ------------------------------------------------------------------
    time_start = '2005-01-01'
    time_end = '2005-01-07'       # short default so it runs fast
    if isinstance(parameters, list):
        for p in parameters:
            k = p.get('key', '')
            if k == 'subset_time_start':
                time_start = p.get('value', time_start)
            elif k == 'subset_time_end':
                time_end = p.get('value', time_end)

    # Fall back to metadata.subsetTime when no explicit parameters were set.
    # This handles Calliope YAML imports where subsetTime is stored in metadata.
    if time_start == '2005-01-01' and time_end == '2005-01-07':
        _meta_subset = (model_data.get('metadata') or {}).get('subsetTime')
        if (isinstance(_meta_subset, (list, tuple)) and len(_meta_subset) == 2
                and _meta_subset[0] and _meta_subset[1]):
            time_start = str(_meta_subset[0])
            time_end   = str(_meta_subset[1])
            log(f"  Using subset_time from model metadata: {time_start} → {time_end}")

    # Highest priority: modelConfig.startDate / endDate from the Run UI
    if model_config_payload.get('startDate'):
        time_start = str(model_config_payload['startDate'])[:10]
    if model_config_payload.get('endDate'):
        time_end   = str(model_config_payload['endDate'])[:10]
    log(f"  subset_time: {time_start} → {time_end}")

    # ------------------------------------------------------------------
    # Technologies
    # ------------------------------------------------------------------
    techs = build_techs_config(technologies)

    # Auto-define any transmission techs referenced by links but not in technologies list
    _ensure_link_techs_defined(techs, links)

    # SPORES: inject spores_score cost class into every investment tech so the
    # run_spores() algorithm can use it as its exploration objective.
    # Must happen before techs.yaml is written to disk (line ~1669).
    _is_spores_run = model_config_payload.get('mode') == 'spores'
    log(f"  [CONFIG] _is_spores_run={_is_spores_run}  raw mode value={model_config_payload.get('mode')!r}")
    if _is_spores_run:
        n_injected = 0
        for tech_cfg in techs.values():
            monetary = (tech_cfg.get('costs') or {}).get('monetary') or {}
            if not isinstance(monetary, dict):
                continue
            # Only inject into investment techs — those with a capital cost on energy_cap
            # or storage_cap. Demand / curtailment / export techs have om_prod but no
            # energy_cap capital cost, so they are intentionally skipped here.
            if 'energy_cap' not in monetary and 'storage_cap' not in monetary:
                continue
            tech_cfg.setdefault('costs', {})['spores_score'] = {
                'energy_cap': 0,
                'interest_rate': 0,
            }
            if 'lifetime' not in (tech_cfg.get('constraints') or {}):
                tech_cfg.setdefault('constraints', {})['lifetime'] = 1
            n_injected += 1
        log(f"  [SPORES] Injected spores_score cost class into {n_injected} investment technologies")

    # SPORES as in Lombardi et al. (2020) — see spores_lombardi.py.  A plan-mode
    # cost-optimal solve followed by backend reruns; scored techs need the nos_score /
    # excl_score cost classes (Calliope-Italy already defines them).
    _lombardi_plan = model_config_payload.get('sporesPlan') or None
    if _lombardi_plan and _lombardi_plan.get('algorithm') != 'lombardi2020':
        _lombardi_plan = None
    if _lombardi_plan:
        from spores_lombardi import normalise_tech
        _scored_base = {normalise_tech(t).split(':')[0] for t in _lombardi_plan.get('scoredTechs') or []}
        for _tn, _tcfg in techs.items():
            _mon = (_tcfg.get('costs') or {}).get('monetary') or {}
            _is_invest = isinstance(_mon, dict) and ('energy_cap' in _mon or 'storage_cap' in _mon)
            if _tn in _scored_base or (not _scored_base and _is_invest):
                _costs = _tcfg.setdefault('costs', {})
                for _cls in ('nos_score', 'excl_score'):
                    _costs.setdefault(_cls, {'interest_rate': 1, 'energy_cap': 0})
        log(f"  [SPORES] Lombardi-2020 plan: slack={_lombardi_plan.get('slack')}, "
            f"{len(_scored_base)} scored techs")

    # Ensure at least one demand tech exists
    has_demand = any(
        (t.get('essentials', {}) or {}).get('parent', t.get('parent', '')) == 'demand'
        for t in technologies
    )
    if not has_demand and techs:
        log("  No demand tech found – adding default electricity demand")
        techs['demand_electricity'] = {
            'essentials': {
                'name': 'Electricity demand',
                'parent': 'demand',
                'carrier': 'electricity',
            },
            'constraints': {'resource': float('-inf'), 'force_resource': True},
        }

    # ------------------------------------------------------------------
    # Locations + links
    # ------------------------------------------------------------------
    locs = build_locations_config(locations, loc_tech_assign, technologies)
    if not locs:
        log("  No locations found – creating a single default region")
        locs = {'region1': {'techs': {tid: None for tid in techs}}}
    else:
        # If demand tech was added automatically, put it in every location
        if not has_demand and 'demand_electricity' in techs:
            for loc in locs.values():
                loc.setdefault('techs', {})['demand_electricity'] = None

        # Ensure template demand techs (power_demand etc.) are assigned to every
        # location that has supply techs.  Templates set demandTypes in a separate
        # CSV column that doesn't reach locationTechAssignments, so we add them
        # here instead of requiring manual wiring.
        demand_tech_ids = [
            tid for tid, tdef in techs.items()
            if (tdef.get('essentials') or {}).get('parent') == 'demand'
        ]
        # Transmission-only hub nodes (e.g. Node_North) must never receive demand.
        transmission_tids = {
            tid for tid, tdef in techs.items()
            if (tdef.get('essentials') or {}).get('parent') == 'transmission'
        }
        demand_already_located = any(
            dtid in (loc_block.get('techs') or {})
            for loc_block in locs.values()
            for dtid in demand_tech_ids
        )
        if demand_tech_ids and not demand_already_located:
            for loc_block in locs.values():
                loc_tech_keys = set(loc_block.get('techs') or {})
                # Skip pure transmission hubs – every tech they have is a transmission tech
                if loc_tech_keys and loc_tech_keys.issubset(transmission_tids):
                    continue
                if loc_tech_keys:
                    for dtid in demand_tech_ids:
                        loc_block['techs'].setdefault(dtid, None)
            log(f"  Assigned demand tech(s) {demand_tech_ids} to supply locations "
                f"(skipping transmission-only hubs)")

    links_cfg = build_links_config(links)

    # ------------------------------------------------------------------
    # Write YAML files
    # ------------------------------------------------------------------

    # Step 1: Write any CSV files embedded in the payload from a calliope_yaml import.
    # These are the original timeseries CSVs (hydro_reservoirs.csv, pv_series.csv, …)
    # that are referenced via `file=xxx.csv` in techs.yaml / locations.yaml.
    # CSV column headers are normalised to lowercase; the companion call below
    # updates the file=csv:col references in locs to match.
    _write_calliope_yaml_csv_files(model_data, config_dir)
    _normalize_locs_csv_col_refs(locs)

    # Step 2: Use actual per-location demand timeseries from demandProfile
    # (set by the frontend when loading a template with a demand CSV).
    # Returns the set of demand tech IDs already handled so the next step skips them.
    _write_demand_profiles(locations, locs, techs, time_start, time_end, config_dir)

    # Step 3: For every remaining tech with a plain scalar `resource`, auto-generate
    # a flat CSV and inject the reference into each location's tech block.
    _write_scalar_demand_timeseries(techs, locs, loc_tech_assign,
                                    time_start, time_end, config_dir,
                                    technologies=technologies)

    # Step 4: Safety net — copy any still-missing 'file=xxx.csv' CSVs from the
    # local templates directory, or generate constant-value placeholders as a last
    # resort.  This handles YAML-imported models where timeSeries was not in the
    # payload (e.g. after page reload or model re-selection).
    _ensure_missing_file_csvs(techs, locs, time_start, time_end, config_dir, overrides)

    with open(config_dir / 'techs.yaml', 'w') as f:
        f.write(dump_yaml({'techs': techs}))
    log("  Wrote techs.yaml")

    locations_doc = {'locations': locs}
    if links_cfg:
        locations_doc['links'] = links_cfg
    with open(config_dir / 'locations.yaml', 'w') as f:
        f.write(dump_yaml(locations_doc))
    log("  Wrote locations.yaml")

    # ── Canonical option-key mappings per solver ─────────────────────────────
    # Each solver only accepts its own option names.  We define both the default
    # options to inject and the camelCase→solver mapping for UI overrides in one
    # place so there is a single source of truth.
    #
    # Key "mip_gap" is a unified camelCase alias accepted from both the frontend
    # UI and model metadata (YAML import).  It is mapped to the solver-specific
    # key by the dict below.
    _SOLVER_INFO = {
        # solver:  (default_options, unified_key→solver_key map)
        'highs_direct': (
            {'mip_rel_gap': 1e-3, 'primal_feasibility_tolerance': 1e-6,
             'dual_feasibility_tolerance': 1e-6, 'ipm_optimality_tolerance': 1e-6},
            {'mipGap': 'mip_rel_gap', 'threads': 'threads', 'timeLimit': 'time_limit',
             'primalTol': 'primal_feasibility_tolerance', 'dualTol': 'dual_feasibility_tolerance',
             # barrier-without-crossover runs (e.g. the Calliope-Italy/Gurobi setup)
             'method': 'solver', 'crossover': 'run_crossover', 'optimalityTol': 'ipm_optimality_tolerance'},
        ),
        'appsi_highs': (
            {'mip_rel_gap': 1e-3, 'primal_feasibility_tolerance': 1e-6,
             'dual_feasibility_tolerance': 1e-6, 'ipm_optimality_tolerance': 1e-6},
            {'mipGap': 'mip_rel_gap', 'threads': 'threads', 'timeLimit': 'time_limit',
             'primalTol': 'primal_feasibility_tolerance', 'dualTol': 'dual_feasibility_tolerance',
             # barrier-without-crossover runs (e.g. the Calliope-Italy/Gurobi setup)
             'method': 'solver', 'crossover': 'run_crossover', 'optimalityTol': 'ipm_optimality_tolerance',
             'logFile': 'log_file'},
        ),
        'highs': (
            {'mip_rel_gap': 1e-3},
            {'mipGap': 'mip_rel_gap', 'threads': 'threads', 'timeLimit': 'time_limit'},
        ),
        'cbc': (
            {'ratioGap': 1e-3},
            {'mipGap': 'ratioGap', 'threads': 'threads', 'timeLimit': 'seconds'},
        ),
        'glpk': (
            {'mipgap': 1e-3},
            {'mipGap': 'mipgap'},
        ),
        'gurobi': (
            {'MIPGap': 1e-3},
            {'mipGap': 'MIPGap', 'threads': 'Threads', 'method': 'Method',
             'feasibilityTol': 'FeasibilityTol', 'optimalityTol': 'OptimalityTol',
             'barConvTol': 'BarConvTol', 'numericFocus': 'NumericFocus',
             'crossover': 'Crossover', 'barHomogeneous': 'BarHomogeneous',
             'presolve': 'Presolve', 'seed': 'Seed'},
        ),
        'cplex': (
            {'epgap': 1e-3},
            {'mipGap': 'epgap', 'threads': 'threads', 'timeLimit': 'timelimit'},
        ),
    }

    _defaults, _key_map = _SOLVER_INFO.get(solver, ({}, {}))

    # Valid option keys for the selected solver — used to strip unrelated keys
    # that may be present in imported YAML metadata (e.g. Gurobi keys when we
    # fall back to CBC).
    _valid_keys = set(_key_map.values()) | set(_defaults.keys())

    solver_options = dict(_defaults)  # start from per-solver defaults

    run_cfg = {
        'solver': solver,
        'backend': 'pyomo',
        'objective_options': {'cost_class': {'monetary': 1}},
        'ensure_feasibility': True,
        'bigM': 1e6,
        'zero_threshold': 1e-10,
        'mode': 'plan',
    }

    # Apply modelConfig overrides (from Run UI) — mode, feasibility, cyclic storage
    if model_config_payload.get('mode') in ('plan', 'operate', 'spores'):
        run_cfg['mode'] = model_config_payload['mode']
    if model_config_payload.get('ensureFeasibility') is not None:
        run_cfg['ensure_feasibility'] = bool(model_config_payload['ensureFeasibility'])
    if model_config_payload.get('cyclicStorage') is not None:
        run_cfg['cyclic_storage'] = bool(model_config_payload['cyclicStorage'])

    # Also honour mode stored in model metadata.runConfig
    # (populated from Calliope YAML import) — only if UI did not explicitly set it.
    _meta_run = (model_data.get('metadata') or {}).get('runConfig') or {}
    if not model_config_payload.get('mode') and _meta_run.get('mode') in ('plan', 'operate', 'spores'):
        run_cfg['mode'] = _meta_run['mode']
    _imported_extras = imported_model_run_extras(_meta_run)
    if _imported_extras.get('objective_cost_class'):
        run_cfg['objective_options'] = {'cost_class': _imported_extras['objective_cost_class']}
    if _imported_extras:
        log(f"  [CONFIG] Imported model settings: {sorted(_imported_extras)}")
    if _lombardi_plan:
        run_cfg['mode'] = 'plan'
        # Score classes must be in the INITIAL objective (weight 0) so their
        # weights can be flipped later via the mutable objective_cost_class param.
        _cc = dict((run_cfg.get('objective_options') or {}).get('cost_class') or {'monetary': 1})
        _cc.setdefault('nos_score', 0)
        _cc.setdefault('excl_score', 0)
        run_cfg['objective_options'] = {'cost_class': _cc}
    # NOTE: ensure_feasibility=False is intentionally NOT inherited from templates.
    # Templates for commercial solvers (Gurobi) set it False; free solvers crash
    # without the unmet_demand slack variable.  The UI can still override via
    # modelConfig.ensureFeasibility (already applied above).

    if solver_options:
        run_cfg['solver_options'] = solver_options

    # Merge solver_options from model metadata.runConfig.solver_options (YAML import).
    # IMPORTANT: only keep keys that are valid for the *current* solver — the
    # template may have been authored for a different solver (e.g. Gurobi) and
    # blindly inheriting its keys (Method, Crossover…) causes Pyomo to crash.
    ui_solver_opts = model_config_payload.get('solverOptions') or {}
    meta_solver_opts = _meta_run.get('solver_options') or {}
    if meta_solver_opts and not ui_solver_opts:
        filtered_meta = {k: v for k, v in meta_solver_opts.items() if k in _valid_keys}
        if filtered_meta:
            run_cfg['solver_options'] = {**run_cfg.get('solver_options', {}), **filtered_meta}

    # Apply UI solver_options (highest priority), mapping camelCase → solver-specific keys.
    if ui_solver_opts:
        mapped = {}
        for ui_key, ui_val in ui_solver_opts.items():
            mapped_key = _key_map.get(ui_key)
            if mapped_key is not None:
                mapped[mapped_key] = ui_val
        if mapped:
            run_cfg['solver_options'] = {**run_cfg.get('solver_options', {}), **mapped}

    # SPORES: build spores_options block for the run: config
    if run_cfg.get('mode') == 'spores':
        _spores_opts = model_config_payload.get('sporesOptions') or {}
        _slack     = float(_spores_opts.get('slack', 10)) / 100.0  # UI sends integer percent
        _n_spores  = int(_spores_opts.get('sporesNumber', 20))
        run_cfg['spores_options'] = {
            'slack':                _slack,
            'spores_number':        _n_spores,
            'score_cost_class':     'spores_score',
            'slack_cost_group':     'systemwide_cost_max',
            'skip_cost_op':         False,
            'save_per_spore':       False,
            # monetary must be explicitly zeroed or it stays at weight 1 and the
            # exploration objective keeps minimising cost — every SPORE then
            # reproduces the cost-optimal design (calliope defaults.yaml uses
            # {spores_score: 1, monetary: 0} for exactly this reason).
            'objective_cost_class': {'spores_score': 1, 'monetary': 0},
        }
        # spores_score must appear in the INITIAL objective (weight 0) — calliope
        # builds the objective expression once at model construction and only cost
        # classes present in this dict get a term.  run_spores() later flips the
        # weights (monetary→0, spores_score→1) via mutable Params; without the
        # spores_score term here that flip leaves an empty objective and every
        # SPORE returns an arbitrary (usually identical) solution.
        run_cfg['objective_options'] = {'cost_class': {'monetary': 1, 'spores_score': 0}}
        log(f"  [SPORES] slack={_slack*100:.0f}%, n_spores={_n_spores}")

    # Pandas >= 2.0 requires full %Y-%m-%d %H:%M:%S format for strptime;
    # bare YYYY-MM-DD strings cause a ValueError in Calliope's timeseries subset.
    import pandas as _pd
    _req_start = _pd.Timestamp(f'{str(time_start)[:10]} 00:00:00')
    _req_end   = _pd.Timestamp(f'{str(time_end)[:10]} 23:00:00')
    # Clamp the requested window to what the timeseries data actually covers.
    # Calliope raises a ModelError if subset_time extends beyond the data — e.g.
    # EnerPlanet series that end at 00:00 on the final day (not 23:00), or a stray
    # end date past the series. Clamping only ever shrinks a valid subset to fit.
    _data_min, _data_max, _freq = _data_time_range(
        config_dir, csv_names=_referenced_csv_files(techs, locs, overrides))
    if _data_min is not None:
        _sub_start = max(_req_start, _data_min)
        _sub_end   = min(_req_end, _data_max)
        if _sub_start >= _sub_end:
            # Requested window doesn't overlap the data — use the full data range.
            _sub_start, _sub_end = _data_min, _data_max
            log(f"  ⚠ Requested subset_time is outside the data range "
                f"[{_data_min} → {_data_max}]; using the full data range instead")
        elif _sub_start != _req_start or _sub_end != _req_end:
            log(f"  Clamped subset_time to data range: {_sub_start} → {_sub_end}")

        # Calliope requires every calendar day in the subset to have the same number
        # of timesteps; a partial leading/trailing day (e.g. data ending at 00:00 on
        # the final day) triggers a ragged-array ValueError in its daily check.
        # Trim the window to whole days.
        if _freq and _freq > _pd.Timedelta(0):
            _steps_per_day = _pd.Timedelta('1D') / _freq
            if float(_steps_per_day).is_integer() and int(_steps_per_day) > 0:
                _steps_per_day = int(_steps_per_day)
                # Snap start up to a day boundary if it isn't already midnight.
                if _sub_start != _sub_start.normalize():
                    _sub_start = _sub_start.normalize() + _pd.Timedelta('1D')
                _total_steps = int((_sub_end - _sub_start) / _freq) + 1
                _n_full_days = _total_steps // _steps_per_day
                if _n_full_days >= 1:
                    _aligned_end = _sub_start + (_n_full_days * _steps_per_day - 1) * _freq
                    if _aligned_end != _sub_end:
                        log(f"  Trimmed subset_time to whole days "
                            f"({_n_full_days}×{_steps_per_day} steps): {_sub_start} → {_aligned_end}")
                        _sub_end = _aligned_end
    else:
        _sub_start, _sub_end = _req_start, _req_end

    model_yaml = {
        'import': ['model_config/techs.yaml', 'model_config/locations.yaml'],
        'model': {
            'name': model_name,
            'calliope_version': '0.6.8',
            'timeseries_data_path': 'model_config',
            'subset_time': [
                _sub_start.strftime('%Y-%m-%d %H:%M:%S'),
                _sub_end.strftime('%Y-%m-%d %H:%M:%S'),
            ],
        },
        'run': run_cfg,
    }
    if overrides:
        model_yaml['overrides'] = {name: normalize_override_ids(ov) for name, ov in overrides.items()}
    if scenarios:
        model_yaml['scenarios'] = scenarios
    if _imported_extras.get('reserve_margin'):
        model_yaml['model']['reserve_margin'] = _imported_extras['reserve_margin']
    # Optional coarser time resolution (e.g. '6H'), as Calliope's resample time function.
    if model_config_payload.get('timeResolution'):
        model_yaml['model']['time'] = {
            'function': 'resample',
            'function_options': {'resolution': str(model_config_payload['timeResolution'])},
        }
    if _imported_extras.get('group_constraints'):
        model_yaml['group_constraints'] = dict(_imported_extras['group_constraints'])
    _slack_group = None
    if _lombardi_plan:
        # Reuse a system-wide monetary cost_max group (Calliope-Italy's
        # systemwide_max_slacked_cost) or add one.  The bound must be finite at build
        # time (an inf bound is dropped) and far above any real system cost.
        _gcs = model_yaml.setdefault('group_constraints', {})
        _slack_group = next((n for n, g in _gcs.items() if isinstance(g, dict)
                             and not g.get('techs') and not g.get('locs')
                             and 'monetary' in (g.get('cost_max') or {})), None)
        if _slack_group is None:
            _slack_group = 'systemwide_cost_max'
            _gcs[_slack_group] = {'cost_max': {'monetary': 1e15}}
        log(f"  [SPORES] slack cost group: {_slack_group}")
    if run_cfg.get('mode') == 'spores':
        # group_constraints provides the cost ceiling that SPORES tightens after the
        # first (cost-optimal) solve to (1+slack)*cost_optimal.  Must be a large
        # FINITE value (calliope's own spores example uses 1e10): an inf bound is
        # dropped at build time, so the slacked budget could never be applied.
        model_yaml.setdefault('group_constraints', {})['systemwide_cost_max'] = {
            'cost_max': {'monetary': 1e10}
        }

    model_yaml_path = Path(work_dir) / 'model.yaml'
    with open(model_yaml_path, 'w') as f:
        f.write(dump_yaml(model_yaml))
    log(f"  Wrote model.yaml  [run.mode={model_yaml.get('run', {}).get('mode')!r}]")

    # ------------------------------------------------------------------
    # Load & run
    # ------------------------------------------------------------------
    _patch_calliope_get_var()
    log("Loading Calliope model …")
    try:
        # Calliope 0.6.8 only applies scenarios passed here (it ignores run.scenario).
        # A scenario may be a named scenario or comma-joined override names.
        active = scenario_to_run or override_to_run
        if active:
            log(f"  Applying scenario/overrides: {active}")
        model = calliope.Model(str(model_yaml_path), **({'scenario': active} if active else {}))
        _time_fn = model._model_run.get_key('model.time', None) or {}
        if _time_fn.get('function') == 'resample':
            log(f"  Time resolution: resample to {_time_fn['function_options']['resolution']} "
                f"({model._model_data.timesteps.size} timesteps)")
    except Exception as _load_exc:
        import traceback as _tb2
        log(f"Calliope load FAILED [{type(_load_exc).__name__}]: {_load_exc}")
        log(_tb2.format_exc())
        raise
    log(f"Running optimisation with solver={solver} …")
    try:
        model.run()
    except Exception as _run_exc:
        import traceback as _tb_run
        log(f"[TRACEBACK]\n{_tb_run.format_exc()}")
        _exc_str = str(_run_exc)
        # Pyomo raises this when CBC (or any subprocess solver) exits without
        # producing a solution file — most common causes on Windows:
        #   1) Missing MSVC DLL dependencies  2) Temp-file path encoding issue
        #   3) Model is numerically infeasible despite ensure_feasibility=True
        if 'did not exit normally' in _exc_str or ('Solver (' in _exc_str and 'exit' in _exc_str):
            raise RuntimeError(
                f"The {solver.upper()} solver failed to produce a solution.\n"
                "Common causes:\n"
                "  • Missing Visual C++ 2022 Redistributable (most common on Windows)\n"
                "  • The downloaded CBC binary does not match your system architecture\n"
                "  • Model is numerically infeasible (try a different solver or check constraints)\n"
                "  • Temp-directory path contains special characters\n\n"
                f"Original error: {_exc_str}\n\n"
                "Suggested fixes:\n"
                "  1) Install Microsoft Visual C++ 2022 Redistributable from Microsoft\n"
                "  2) Re-download CBC via Settings → Python Environment\n"
                "  3) Switch to 'highs' solver in the Run configuration"
            ) from _run_exc
        raise  # unknown error — propagate as-is
    log("Optimisation finished. Extracting results …")

    # Detect whether results carry the extra 'spores' dimension produced by run_spores().
    # When True, the standard per-variable extractions are redirected to SPORE 0 (the
    # cost-optimal solution) and the full per-SPORE breakdown goes into 'spores_data'.
    _ds_check = getattr(model, 'results', None)
    _spores_dim_present = (
        _ds_check is not None and
        'spores' in getattr(_ds_check, 'dims', {})
    )
    if _spores_dim_present:
        log(f"  [SPORES] Results contain {len(_ds_check.spores)} SPORE(s) — extracting per-SPORE data")

    # ------------------------------------------------------------------
    # Extract results
    # ------------------------------------------------------------------
    results = {
        'model_name': model_name,
        'solver': solver,
        'success': True,
        'termination_condition': 'optimal',
    }

    ds = getattr(model, 'results', None)
    if ds is None:
        log("WARNING: model.results is None – no results to extract")
        return results

    # Tech metadata map: {tech_name: {parent, carrier_out, display_name}}
    # Priority (highest wins):
    #   Tier 1 — model.inputs.inheritance  (Calliope runtime, authoritative parent chain)
    #   Tier 2 — raw technologies list     (frontend model definition, has carrier_out + display name)
    # The richer dict lets the frontend distinguish substations (conv+electricity)
    # from hydrogen/heat conversion techs without relying on name heuristics.
    try:
        tech_meta = {}

        # Tier 2: technology definitions passed in (carrier_out + display name)
        for tdef in (technologies or []):
            tn = tdef.get('id') or tdef.get('name', '')
            if not tn:
                continue
            ess = tdef.get('essentials') or {}
            parent = ess.get('parent') or tdef.get('parent', '')
            carrier_out = ess.get('carrier_out') or ess.get('carrier', '')
            if isinstance(carrier_out, list):
                carrier_out = carrier_out[0] if carrier_out else ''
            display_name = ess.get('name') or tdef.get('name', tn)
            color = ess.get('color') or tdef.get('color', '')
            tech_meta[tn] = {
                'parent':       str(parent).strip(),
                'carrier_out':  str(carrier_out).strip().lower(),
                'display_name': str(display_name),
                'color':        str(color),
            }

        # Tier 1: override parent from Calliope's inheritance map (most authoritative)
        inputs = getattr(model, 'inputs', None)
        if inputs is not None and 'inheritance' in inputs:
            parents_da = inputs['inheritance']
            for coord_val in parents_da['techs'].values:
                tn = str(coord_val)
                if ':' in tn:
                    continue   # per-link 'tech:remote' copy of a transmission tech
                # inheritance string: "supply_plus,supply,tech_groups,tech" — first = direct parent
                inh_val = str(parents_da.sel(techs=coord_val).values)
                parent = inh_val.split(',')[0].strip() if inh_val else 'supply'
                if tn not in tech_meta:
                    tech_meta[tn] = {'parent': parent, 'carrier_out': '', 'display_name': tn}
                else:
                    tech_meta[tn]['parent'] = parent  # Calliope overrides frontend parent

        if tech_meta:
            results['tech_metadata'] = tech_meta
            # Keep backward-compatible flat map for older frontend sessions
            results['tech_parents'] = {k: v['parent'] for k, v in tech_meta.items()}

    except Exception as e:
        log(f"  Could not extract tech_metadata: {e}")

    # Termination condition
    tc = (getattr(ds, 'attrs', {}) or {}).get('termination_condition', 'optimal')
    results['termination_condition'] = str(tc)

    # SPORES: collect per-SPORE capacities, generation, and costs into spores_data.
    # Also sets ds to SPORE 0 (cost-optimal) so the remainder of extraction works
    # identically to a normal plan-mode run.
    if _spores_dim_present:
        try:
            spores_list = []
            for _s in ds.spores.values:
                _spore_ds = ds.sel(spores=_s)
                _cap  = _spore_ds['energy_cap'].to_pandas() if 'energy_cap' in _spore_ds else {}
                _cost = float(_spore_ds['cost'].sel(costs='monetary').sum().values) if 'cost' in _spore_ds else None
                _gen  = (_spore_ds['carrier_prod'].sum(dim='timesteps').to_pandas()
                         if 'carrier_prod' in _spore_ds else {})
                spores_list.append({
                    'spore_id':   int(_s),
                    'cost':       _cost,
                    'capacities': ({str(k): (float(v) if v == v else 0) for k, v in _cap.items()}
                                   if hasattr(_cap, 'items') else {}),
                    'generation': ({str(k): (float(v) if v == v else 0) for k, v in _gen.items()}
                                   if hasattr(_gen, 'items') else {}),
                })
            results['spores_data'] = spores_list
            log(f"  [SPORES] Collected {len(spores_list)} SPORE result(s)")
            # Slice ds to SPORE 0 so all downstream single-run extractions work normally
            ds = ds.sel(spores=0)
        except Exception as e:
            log(f"  [SPORES] Could not extract per-SPORE data: {e}")

    # Total cost (objective)
    if 'cost' in ds:
        try:
            # Monetary class only: models may carry other cost classes (co2,
            # SPORES scores) that must not be added into the system cost.
            _cost = ds['cost']
            if 'costs' in _cost.dims and 'monetary' in _cost.costs.values:
                _cost = _cost.sel(costs='monetary')
            results['objective'] = float(_cost.sum().values)
        except Exception as e:
            log(f"  Could not extract objective: {e}")

    # Technology capacities
    if 'energy_cap' in ds:
        try:
            cap = ds['energy_cap'].to_pandas()
            results['capacities'] = {
                str(k): (float(v) if v == v else 0)   # nan → 0
                for k, v in cap.items()
            }
        except Exception as e:
            log(f"  Could not extract capacities: {e}")

    # Generation totals (sum over timesteps)
    if 'carrier_prod' in ds:
        try:
            gen = ds['carrier_prod'].sum(dim='timesteps').to_pandas()
            results['generation'] = {
                str(k): (float(v) if v == v else 0)
                for k, v in gen.items()
            }
        except Exception as e:
            log(f"  Could not extract generation: {e}")

    # Storage capacity {loc::tech} (energy)
    if 'storage_cap' in ds:
        try:
            results['storage_capacities'] = {
                str(k): (float(v) if v == v else 0) for k, v in ds['storage_cap'].to_pandas().items()}
        except Exception as e:
            log(f"  Could not extract storage capacities: {e}")

    # Consumption {loc::tech::carrier} of the demand techs (demands and optional sinks such as
    # export / curtailment), positive, summed over timesteps
    if 'carrier_con' in ds:
        try:
            parents = results.get('tech_parents') or {}
            con = ds['carrier_con'].sum(dim='timesteps').to_pandas()
            results['consumption'] = {
                str(k): abs(float(v)) if v == v else 0.0 for k, v in con.items()
                if parents.get(str(k).split('::')[1]) == 'demand'}
        except Exception as e:
            log(f"  Could not extract consumption: {e}")

    try:
        _res = getattr(model, 'inputs', None)
        if _res is not None and 'timestep_resolution' in _res:
            from engine_common import result_units
            results['units'] = result_units(_res['timestep_resolution'].values)
    except Exception as e:
        log(f"  Could not extract units: {e}")

    # Dispatch timeseries: hourly carrier_prod per tech (summed over locations)
    if 'carrier_prod' in ds:
        try:
            import numpy as np
            prod = ds['carrier_prod']
            lt_dim = next((d for d in prod.dims if 'loc_tech' in d), None)
            if lt_dim:
                timestamps = [str(t) for t in prod['timesteps'].values]
                dispatch_by_tech = {}

                for coord_val in prod[lt_dim].values:
                    parts = str(coord_val).split('::')
                    tech = parts[1] if len(parts) >= 3 else (parts[0] if len(parts) == 1 else parts[1])
                    tech_base = tech.split(':')[0]

                    vals = prod.sel({lt_dim: coord_val}).values.astype(float)
                    vals = np.where(np.isnan(vals), 0.0, vals)

                    if 'demand' in tech_base.lower():
                        continue
                    # Skip transmission techs — they have a ':dest_loc' suffix in tech name
                    if ':' in tech:
                        continue

                    if tech_base not in dispatch_by_tech:
                        dispatch_by_tech[tech_base] = np.zeros(len(timestamps))
                    dispatch_by_tech[tech_base] += vals

                results['dispatch'] = {k: [round(float(v), 3) for v in arr.tolist()]
                                        for k, arr in dispatch_by_tech.items()
                                        if arr.sum() > 0}
                results['timestamps'] = timestamps

        except Exception as e:
            log(f"  Could not extract dispatch timeseries: {e}")

    # Transmission flow timeseries.
    # Replicates exactly what model.plot.flows() does internally (flows.py _production_data):
    #
    #   for location in fa.locs.values:           ← location = DESTINATION (to_loc)
    #     for carrier in fa.carriers.values:
    #       df = fa.sel(carriers=c, locs=location).to_pandas()  ← rows=techs, cols=timesteps
    #       for tech, ts in df.iterrows():
    #         if len(tech.split(':')) > 1:         ← "tx_type:from_location"
    #           transmission_type, from_location = tech.split(':')
    #
    # carrier_prod at (to_loc, "tx_type:from_loc") = power ARRIVING at to_loc FROM from_loc.
    if 'carrier_prod' not in ds:
        log("  Skipping transmission flow extraction: carrier_prod not in model results")
    else:
        try:
            import numpy as np
            fa = model.get_formatted_array('carrier_prod')
            # SPORES: get_formatted_array reads model.results (has spores dim); use SPORE 0
            if 'spores' in fa.dims:
                fa = fa.sel(spores=0)
            tx_timestamps = results.get('timestamps') or [str(t) for t in fa.timesteps.values]

            # raw_tx["to_loc::from_loc"] = summed production arriving at to_loc from from_loc (1D)
            raw_tx = {}
            for location in fa.locs.values:
                to_loc = str(location)
                for carrier in fa.carriers.values:
                    # df: rows = tech strings, columns = timesteps
                    sub = fa.sel(carriers=carrier, locs=location)
                    if sub.dims[0] != 'techs':
                        sub = sub.transpose('techs', 'timesteps')
                    df = sub.to_pandas()
                    for tech_name, ts in df.iterrows():
                        tech = str(tech_name)
                        if len(tech.split(':')) < 2:
                            continue  # not transmission (flows.py: len(tech.split(":")) > 1)
                        from_loc = tech.split(':', 1)[1]
                        if from_loc == to_loc:
                            continue
                        vals = np.where(np.isnan(ts.values), 0.0, ts.values.astype(float))
                        # Skip link-timesteps that are entirely zero to avoid building millions
                        # of raw_tx entries for inactive links in large sparse models.
                        if np.abs(vals).max() < 1e-6:
                            continue
                        key = f"{to_loc}::{from_loc}"
                        if key not in raw_tx:
                            raw_tx[key] = np.zeros(len(vals))
                        raw_tx[key] += vals

            # Build undirected net flow per pair keyed as "a::b" (a < b lexically).
            # raw_tx["B::A"] = A→B flow (power arriving at B from A).
            # Net A→B = raw_tx["B::A"] - raw_tx["A::B"]
            #
            # CAP: with large models (e.g. 2000+ locations) there can be millions of
            # pairs whose serialisation would produce gigabytes of JSON, hanging the
            # service.  We keep only the MAX_TX_PAIRS pairs with the highest peak flow.
            MAX_TX_PAIRS = 500

            processed_pairs = set()
            pair_stats = {}   # pair_key → (net_array, abs_peak)
            for key in list(raw_tx.keys()):
                to_loc, from_loc = key.split('::', 1)
                a, b = sorted([to_loc, from_loc])
                pair_key = f"{a}::{b}"
                if pair_key in processed_pairs:
                    continue
                processed_pairs.add(pair_key)
                n = len(raw_tx[key])
                a_to_b = raw_tx.get(f"{b}::{a}", np.zeros(n))
                b_to_a = raw_tx.get(f"{a}::{b}", np.zeros(n))
                net = a_to_b - b_to_a
                abs_peak = float(np.abs(net).max()) if n else 0.0
                # Skip pairs with no actual flow
                if abs_peak < 1e-6:
                    continue
                pair_stats[pair_key] = (a, b, net, abs_peak)

            total_pairs = len(pair_stats)
            if total_pairs > MAX_TX_PAIRS:
                log(f"  WARNING: {total_pairs} active transmission pairs — keeping top {MAX_TX_PAIRS} by peak flow to avoid oversized response")
                top_keys = sorted(pair_stats, key=lambda k: pair_stats[k][3], reverse=True)[:MAX_TX_PAIRS]
                pair_stats = {k: pair_stats[k] for k in top_keys}

            tx_flow = {}
            for pair_key, (a, b, net, _) in pair_stats.items():
                tx_flow[pair_key] = {
                    'from': a,
                    'to':   b,
                    'timeseries': [round(float(v), 3) for v in net.tolist()],
                }

            if tx_flow:
                results['transmission_flow'] = tx_flow
                log(f"  Extracted transmission flow for {len(tx_flow)} pair(s)"
                    + (f" (capped from {total_pairs})" if total_pairs > MAX_TX_PAIRS else ""))
            else:
                log("  No active transmission flows found in carrier_prod")

            if 'timestamps' not in results:
                results['timestamps'] = tx_timestamps

        except Exception as e:
            import traceback as _tb
            log(f"  Could not extract transmission flow timeseries: {e}")
            log(_tb.format_exc())

    # Net imports/exports by location (G2) — derived from transmission_flow already extracted.
    # For each pair "a::b": net > 0 means net flow a→b (a exports, b imports).
    if 'transmission_flow' in results:
        try:
            import numpy as np
            imports_by_loc = {}
            exports_by_loc = {}
            for flow in results['transmission_flow'].values():
                from_loc = flow['from']
                to_loc   = flow['to']
                ts = np.array(flow['timeseries'], dtype=float)
                pos = np.maximum(ts,  0.0)   # a→b: from_loc exports, to_loc imports
                neg = np.maximum(-ts, 0.0)   # b→a: to_loc exports, from_loc imports
                imports_by_loc[to_loc]   = imports_by_loc.get(to_loc,   0.0) + float(pos.sum())
                imports_by_loc[from_loc] = imports_by_loc.get(from_loc, 0.0) + float(neg.sum())
                exports_by_loc[from_loc] = exports_by_loc.get(from_loc, 0.0) + float(pos.sum())
                exports_by_loc[to_loc]   = exports_by_loc.get(to_loc,   0.0) + float(neg.sum())
            results['imports_by_location'] = {k: round(v, 3) for k, v in imports_by_loc.items() if v > 1e-3}
            results['exports_by_location'] = {k: round(v, 3) for k, v in exports_by_loc.items() if v > 1e-3}
        except Exception as e:
            log(f"  Could not extract imports/exports by location: {e}")

    # Demand timeseries from carrier_con (demand techs consume electricity)
    if 'carrier_con' in ds:
        try:
            import numpy as np
            con = ds['carrier_con']
            lt_dim_con = next((d for d in con.dims if 'loc_tech' in d), None)
            if lt_dim_con:
                timestamps = results.get('timestamps') or [str(t) for t in con['timesteps'].values]
                demand_vals = np.zeros(len(timestamps))
                has_demand = False
                for coord_val in con[lt_dim_con].values:
                    parts = str(coord_val).split('::')
                    tech = parts[1] if len(parts) >= 3 else (parts[0] if len(parts) == 1 else parts[1])
                    tech_base = tech.split(':')[0]
                    if 'demand' in tech_base.lower():
                        vals = con.sel({lt_dim_con: coord_val}).values.astype(float)
                        demand_vals += np.abs(np.where(np.isnan(vals), 0.0, vals))
                        has_demand = True
                if has_demand:
                    results['demand_timeseries'] = [round(float(v), 3) for v in demand_vals.tolist()]
                    if 'timestamps' not in results:
                        results['timestamps'] = timestamps

                # Per-location demand (total MWh), grouped by location — for the
                # region choropleth "demand" layer.
                demand_by_loc = {}
                for coord_val in con[lt_dim_con].values:
                    parts = str(coord_val).split('::')
                    tech = parts[1] if len(parts) >= 3 else (parts[0] if len(parts) == 1 else parts[1])
                    if 'demand' in tech.split(':')[0].lower():
                        loc = parts[0]
                        vals = con.sel({lt_dim_con: coord_val}).values.astype(float)
                        tot = float(np.nansum(np.abs(vals)))
                        if tot > 0:
                            demand_by_loc[loc] = demand_by_loc.get(loc, 0.0) + tot
                if demand_by_loc:
                    results['demand_by_location'] = {k: round(v, 3) for k, v in demand_by_loc.items()}
        except Exception as e:
            log(f"  Could not extract demand timeseries: {e}")

    # Demand MWh by location (choropleth)
    if 'carrier_con' in ds:
        try:
            import numpy as np
            con = ds['carrier_con']
            lt_dim_con2 = next((d for d in con.dims if 'loc_tech' in d), None)
            if lt_dim_con2:
                demand_by_loc = {}
                for coord_val in con[lt_dim_con2].values:
                    parts = str(coord_val).split('::')
                    loc  = parts[0] if len(parts) >= 2 else ''
                    tech = parts[1] if len(parts) >= 2 else parts[0]
                    tech_base = tech.split(':')[0]
                    if 'demand' in tech_base.lower() and loc:
                        vals = con.sel({lt_dim_con2: coord_val}).values.astype(float)
                        vals = np.abs(np.where(np.isnan(vals), 0.0, vals))
                        demand_by_loc[loc] = demand_by_loc.get(loc, 0.0) + float(vals.sum())
                if demand_by_loc:
                    results['demand_by_location'] = {k: round(v, 3) for k, v in demand_by_loc.items()}
        except Exception as e:
            log(f"  Could not extract demand by location: {e}")

    # Unmet demand (G1). Without it an infeasible-but-slack-padded run looks healthy.
    # The contract objective stays the summed monetary cost: the unmet x bigM penalty
    # is in the solver objective (attrs objective_function_value) but not in it.
    try:
        unmet = _unmet_demand_results(ds)
        if unmet:
            results.update(unmet)
            log(f"  WARNING: unmet demand {unmet['total_unmet_demand_mwh']:.3f} across "
                f"{len(unmet['unmet_demand_by_location'])} location(s): "
                f"{unmet['unmet_demand_by_location']} — solver objective "
                f"{ds.attrs.get('objective_function_value')} includes its bigM penalty")
    except Exception as e:
        log(f"  Could not extract unmet demand: {e}")

    # Location coordinates — makes results self-describing for map exports (pie map).
    try:
        loc_coords = {}
        for loc in (locations or []):
            nm = loc.get('name') or loc.get('id')
            la = loc.get('lat') if loc.get('lat') is not None else loc.get('latitude')
            lo = loc.get('lng') if loc.get('lng') is not None else (loc.get('lon') if loc.get('lon') is not None else loc.get('longitude'))
            if nm and la is not None and lo is not None:
                loc_coords[str(nm)] = [float(la), float(lo)]
        if loc_coords:
            results['coordinates'] = loc_coords
    except Exception as e:
        log(f"  Could not extract coordinates: {e}")


    # Cost breakdown by technology
    # Calliope 0.6 uses a MultiIndex dimension 'loc_techs_cost' shaped as
    # (costs, loc_techs_cost).  We sum over locations so what remains is
    # cost-class × technology.
    if 'cost' in ds:
        try:
            cost_da = ds['cost']
            dims = cost_da.dims  # e.g. ('costs', 'loc_techs_cost')
            # Prefer summing over the location-carrying dimension
            loc_dim = next(
                (d for d in dims if 'loc' in d and d != 'costs'),
                None
            )
            if loc_dim:
                # loc_techs_cost values look like "Berlin::solar_pv"
                # Monetary class only (co2 / SPORES score classes are not money),
                # then group by technology name
                if 'costs' in dims and 'monetary' in cost_da.costs.values:
                    cost_flat = cost_da.sel(costs='monetary')
                else:
                    cost_flat = cost_da.sum(dim='costs')  # drop cost-class dim
                costs_dict = {}
                # "Berlin::solar_pv" → "solar_pv"; a link end "a::inter_zonal:b" → "inter_zonal"
                for coord_val, val in zip(cost_flat[loc_dim].values, cost_flat.values):
                    tech = str(coord_val).split('::')[-1].split(':')[0]
                    v = float(val) if val == val else 0.0
                    costs_dict[tech] = costs_dict.get(tech, 0.0) + v
                # revenues (exports, markets) are negative costs and part of the objective
                results['costs_by_tech'] = {k: v for k, v in costs_dict.items() if v != 0}

                # Also expose a per-location breakdown for the Results UI
                loc_breakdown = {}
                for coord_val, val in zip(cost_flat[loc_dim].values, cost_flat.values):
                    parts = str(coord_val).split('::')
                    if len(parts) >= 2:
                        loc, tech = parts[0], parts[-1].split(':')[0]
                        techs_at = loc_breakdown.setdefault(loc, {})
                        techs_at[tech] = techs_at.get(tech, 0.0) + (float(val) if val == val else 0.0)
                results['costs_by_location'] = loc_breakdown
            else:
                # Fallback: legacy 'locs' dim
                cost_by_tech = cost_da.sum(dim=dims[0] if len(dims) > 1 else dims[0]).to_pandas()
                costs_dict = {}
                if hasattr(cost_by_tech, 'items'):
                    for k, v in cost_by_tech.items():
                        costs_dict[str(k)] = float(v) if v == v else 0
                results['costs_by_tech'] = costs_dict
        except Exception as e:
            log(f"  Could not extract cost breakdown: {e}")

    log(f"Objective value: {results.get('objective', 'N/A')}")
    if _lombardi_plan:
        results.update(_run_lombardi_spores(model, _lombardi_plan, _slack_group))
    return results


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

def main():
    if len(sys.argv) < 3:
        out = {'success': False, 'error': 'Usage: calliope_runner.py <input.json> <output.json>'}
        print(json.dumps(out))
        sys.exit(1)

    input_file = sys.argv[1]
    output_file = sys.argv[2]

    try:
        with open(input_file, 'r', encoding='utf-8') as fh:
            model_data = json.load(fh)
    except Exception as e:
        out = {'success': False, 'error': f'Failed to read input file: {e}'}
        with open(output_file, 'w') as fh:
            json.dump(out, fh)
        sys.exit(1)

    work_dir = tempfile.mkdtemp(prefix='calliope_run_')
    log(f"Working directory: {work_dir}")

    try:
        result = run_model(model_data, work_dir)
    except Exception as e:
        result = {
            'success': False,
            'error': str(e),
            'traceback': traceback.format_exc(),
        }
        log(f"ERROR: {e}")
        log(traceback.format_exc())
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)

    with open(output_file, 'w', encoding='utf-8') as fh:
        json.dump(result, fh, indent=2, default=str)

    log(f"Results written to {output_file}")

    if not result.get('success', True):
        sys.exit(1)


if __name__ == '__main__':
    main()
