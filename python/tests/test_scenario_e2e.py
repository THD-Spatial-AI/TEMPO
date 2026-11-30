"""
End-to-end scenario runs on the Calliope 0.7 and PyPSA engines, shaped like the RQ1
Italy week: override "2050_eff,no_old_techs,res_3H" with HiGHS interior point, no crossover.

The fixture carries the Italy features these runs used to fail on:
  - 2050_eff switches each node's demand to another file (`file=demand_2050_eff.csv`)
  - no_old_techs switches off a tech whose name is not a valid 0.7 id ('oil_&_other')
  - existing pumped hydro with fixed capacity and energy_eff 0.87, which PyPSA models as
    charge/discharge links tied by charge == 0.87 x discharge. At Italy's size (1356000 kW)
    linopy's LP file writes the discharge capacity with 12 significant digits and the tie
    misses HiGHS's tolerance, so the PyPSA test scales the fixture to that size.

    <calliope07-venv>/python -m pytest python/tests/test_scenario_e2e.py -v
    <pypsa-venv>/python -m pytest python/tests/test_scenario_e2e.py -v
"""
import json
import re
import sys
from datetime import datetime, timedelta
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))

REF = Path(__file__).parent.parent.parent / 'scripts' / 'reference_model.json'
SCENARIO = '2050_eff,no_old_techs,res_3H'


def _csv(value):
    t0 = datetime(2005, 1, 1)
    rows = ['time,north,south'] + [f'{t0 + timedelta(hours=h):%Y-%m-%d %H:%M:%S},{value},{value}'
                                   for h in range(24 * 7)]
    return '\n'.join(rows) + '\n'


def _model(log_file, override=None, scale=1):
    m = json.loads(REF.read_text())
    m['modelConfig']['solverOptions'] = {'method': 'ipm', 'crossover': 'off', 'logFile': str(log_file)}
    m['technologies'] += [
        {'name': 'oil_&_other', 'essentials': {'parent': 'supply', 'carrier_out': 'electricity'},
         'constraints': {'energy_cap_max': 1000, 'lifetime': 25},
         'costs': {'monetary': {'energy_cap': 1, 'om_prod': 0.001, 'interest_rate': 0.05}}},
        {'name': 'phs', 'essentials': {'parent': 'storage', 'carrier': 'electricity'},
         'constraints': {'energy_cap_equals': 135.6, 'storage_cap_equals': 678, 'energy_eff': 0.87,
                         'lifetime': 60},
         'costs': {'monetary': {'om_annual': 0.001, 'interest_rate': 0.05}}},
    ]
    for loc in m['locations']:
        loc.pop('demandProfile', None)
        loc['techs']['oil_&_other'] = None
        loc['techs']['power_demand'] = {'constraints': {'resource': 'file=demand_base.csv'}}
    m['locations'][0]['techs']['phs'] = None
    for tech in m['technologies']:
        cons = tech.get('constraints') or {}
        for key in ('energy_cap_max', 'storage_cap_max', 'energy_cap_equals', 'storage_cap_equals'):
            if key in cons:
                cons[key] *= scale
    m['timeSeries'] = [
        {'name': n, 'fileName': f'{n}.csv', 'columns': ['time', 'north', 'south'], 'csvContent': _csv(v)}
        for n, v in (('demand_base', -100 * scale), ('demand_2050_eff', -50 * scale))]
    m['overrides'] = {
        '2050_eff': {'locations': {loc: {'techs': {'power_demand': {'constraints': {
            'resource': 'file=demand_2050_eff.csv'}}}} for loc in ('north', 'south')}},
        'no_old_techs': {'techs': {'oil_&_other': {'exists': False}}},
        'res_3H': {'model': {'time': {'function': 'resample', 'function_options': {'resolution': '3H'}}}},
    }
    if override:
        m['override'] = override
    return m


def _total_demand(res):
    def total(v):
        if isinstance(v, dict):
            return sum(total(x) for x in v.values())
        if isinstance(v, list):
            return sum(total(x) for x in v)
        return abs(float(v)) if isinstance(v, (int, float)) else 0.0
    return total(res['demand_timeseries'])


def _assert_ipx_without_crossover(log_file):
    text = Path(log_file).read_text()
    assert 'IPX' in text and re.search(r'Status crossover:\s+not run', text), text[-2000:]


def _run_scenario(runner, tmp_path, scale=1):
    for sub in ('b', 's'):
        (tmp_path / sub).mkdir()
    base = runner.run_model(_model(tmp_path / 'base.log', scale=scale), str(tmp_path / 'b'), lambda _: None)
    logs = []
    log_file = tmp_path / 'scen.log'
    res = runner.run_model(_model(log_file, SCENARIO, scale), str(tmp_path / 's'), logs.append)
    assert base['termination_condition'] == 'optimal'
    assert res['termination_condition'] == 'optimal', '\n'.join(logs[-30:])
    assert len(res['timestamps']) == 56                         # a week at 3H
    # 2050_eff halves the demand energy over the window (steps report energy, so 3H keeps it)
    assert _total_demand(res) == pytest.approx(0.5 * _total_demand(base), rel=1e-3)
    assert not [k for k in res['capacities'] if 'oil' in k]    # no_old_techs applied
    assert [k for k in base['capacities'] if 'oil' in k]        # …and the tech exists without it
    _assert_ipx_without_crossover(log_file)
    return res, logs


def test_calliope07_italy_style_scenario_solves(tmp_path):
    calliope = pytest.importorskip('calliope')
    if not calliope.__version__.startswith('0.7'):
        pytest.skip('needs the Calliope 0.7 venv')
    import calliope07_runner
    _, logs = _run_scenario(calliope07_runner, tmp_path)
    assert any("override '2050_eff': data table" in l for l in logs)


def test_pypsa_italy_style_scenario_solves_with_fixed_storage_tie(tmp_path):
    pytest.importorskip('pypsa')
    import pypsa_runner
    res, _ = _run_scenario(pypsa_runner, tmp_path, scale=1e4)    # kW, like Italy
    phs = [v for k, v in res['capacities'].items() if k.endswith('::phs')]
    assert phs and phs[0] == pytest.approx(1356000, rel=1e-3)   # fixed existing capacity kept
