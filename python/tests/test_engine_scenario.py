"""
Engine-side scenario / override resolution (engine_scenario, used by the PyPSA runner):
Italy-style overrides 2050_eff (demand switched to another file), no_old_techs
(techs.<t>.exists: false) and res_3H (model.time resample).

    python -m pytest python/tests/test_engine_scenario.py -v
    <pypsa-venv>/python -m pytest python/tests/test_engine_scenario.py -v   (also builds the network)
"""
import json
import sys
from datetime import datetime, timedelta
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))

import engine_scenario as es  # noqa: E402
import pypsa_translate as tr  # noqa: E402

REF = Path(__file__).parent.parent.parent / 'scripts' / 'reference_model.json'


def _csv(value):
    """8760 hourly rows of a constant demand for both locations."""
    t0 = datetime(2005, 1, 1)
    rows = ['time,north,south'] + [f'{t0 + timedelta(hours=h):%Y-%m-%d %H:%M:%S},{value},{value}'
                                   for h in range(8760)]
    return '\n'.join(rows) + '\n'


def _model():
    m = json.loads(REF.read_text())
    m['modelConfig'].update(startDate='2005-01-01', endDate='2005-12-31')
    m['technologies'].append({'name': 'ccgt', 'essentials': {'parent': 'supply', 'carrier_out': 'electricity'},
                              'constraints': {'energy_cap_equals': 50, 'lifetime': 25},
                              'costs': {'monetary': {'om_prod': 0.05}}})
    for loc in m['locations']:
        loc['techs']['ccgt'] = None
        loc['techs']['power_demand'] = {'constraints': {'resource': 'file=demand_base.csv'}}
    m['timeSeries'] = [
        {'name': n, 'fileName': f'{n}.csv', 'columns': ['time', 'north', 'south'], 'csvContent': _csv(v)}
        for n, v in (('demand_base', -100), ('demand_2050_eff', -50))]
    m['overrides'] = {
        '2050_eff': {'locations.north.techs.power_demand.constraints.resource': 'file=demand_2050_eff.csv',
                     'locations.south.techs.power_demand.constraints.resource': 'file=demand_2050_eff.csv'},
        'no_old_techs': {'techs': {'ccgt': {'exists': False}}},
        'res_3H': {'model': {'time': {'function': 'resample', 'function_options': {'resolution': '3H'}}}},
        'slack': {'group_constraints': {'systemwide_max_slacked_cost': {'cost_max': {'monetary': 1e15}}}},
    }
    m['scenarios'] = {'rq1': ['2050_eff', 'no_old_techs', 'res_3H']}
    return m


def test_expand_scenario_nested_and_comma_joined():
    sc = {'a': ['x', 'b'], 'b': 'y,z'}
    assert es.expand_scenario('a', sc) == ['x', 'y', 'z']
    assert es.expand_scenario('2050_eff, no_old_techs,res_3H', {}) == ['2050_eff', 'no_old_techs', 'res_3H']


@pytest.mark.parametrize('field,value', [('override', '2050_eff,no_old_techs,res_3H'), ('scenario', 'rq1')])
def test_overrides_applied_before_translation(field, value):
    logs = []
    m = _model()
    m[field] = value
    resolved = es.apply_scenario(m, logs.append)
    assert 'scenario' not in resolved and 'override' not in resolved
    assert 'ccgt' in m['locations'][0]['techs']                     # input not mutated

    spec, _ = tr.translate_model(resolved)
    assert not [g for g in spec['generators'] if g['name'].endswith('::ccgt')]
    assert {ld['name']: set(ld['p_set']) for ld in spec['loads']} == \
        {'north::power_demand': {50.0}, 'south::power_demand': {50.0}}
    assert spec['meta']['time_resolution'] == '3H'
    assert any('ccgt removed' in l for l in logs)
    assert any('timeResolution = 3H' in l for l in logs)


def test_untranslatable_key_and_missing_override_are_logged():
    logs = []
    m = _model()
    m['override'] = 'slack,missing'
    es.apply_scenario(m, logs.append)
    assert any("WARNING: override key 'group_constraints.systemwide_max_slacked_cost.cost_max.monetary'" in l
               for l in logs)
    assert any("WARNING: override 'missing' not found" in l for l in logs)


def test_location_override_drops_demand_profile_and_matches_case():
    m = _model()
    m['locations'][0]['demandProfile'] = {'timeseries': [1, 2, 3]}
    m['overrides'] = {'o': {'locations': {'NORTH': {'techs': {'power_demand': {'constraints': {'resource': -7}}}}}}}
    m['override'] = 'o'
    out = es.apply_scenario(m, lambda _: None)
    assert 'demandProfile' not in out['locations'][0]
    assert out['locations'][0]['techs']['power_demand']['constraints']['resource'] == -7


def test_no_scenario_returns_model_unchanged():
    m = _model()
    assert es.apply_scenario(m, lambda _: None) is m


def test_full_year_at_3h_gives_2920_snapshots():
    pytest.importorskip('pypsa')
    m = _model()
    m['override'] = '2050_eff,no_old_techs,res_3H'
    spec, _ = tr.translate_model(es.apply_scenario(m, lambda _: None))
    assert len(tr.build_network(spec).snapshots) == 2920
