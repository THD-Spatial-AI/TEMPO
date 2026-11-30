"""
Calliope 0.7 and PyPSA must solve the same problem as Calliope 0.6.8. These pin the
translation gaps the RQ1 Italy audit found (request sections A-C):

  A1 per-link costs          A2 energy_cap_per_storage_cap_equals   A3 scalar sinks at 3H
  A4 tech-level force_resource with a location resource             A5 resource_cap_equals
  A6/B3 dropped keys are limitations                                 B1 systemwide caps
  B2 storage power/energy ratio                                      C1-C4 result contract

The translation tests run on any Python; the solve tests need the engine venv:
    python -m pytest python/tests/test_parity_fixes.py -v
    <calliope07-venv>/python -m pytest python/tests/test_parity_fixes.py -v
    <pypsa-venv>/python -m pytest python/tests/test_parity_fixes.py -v
"""
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))

import calliope07_translate as t07  # noqa: E402
import engine_diagnostics as diag  # noqa: E402
import pypsa_translate as tpy  # noqa: E402

REF = Path(__file__).parent.parent.parent / 'scripts' / 'reference_model.json'


# ── 0.7 translation ────────────────────────────────────────────────────────────

def test_link_costs_reach_the_link_tech():
    out = t07.build_transmission_techs_07(
        [{'from': 'A', 'to': 'B', 'tech': 'line', 'capacity': 500,
          'linkConfig': {'constraints': {'energy_cap_max': 500},
                         'costs': {'monetary': {'energy_cap': 450, 'om_prod': 0.002}}}}],
        {'line': {'base_tech': 'transmission', 'carrier_in': 'electricity', 'carrier_out': 'electricity'}},
        {}, [])
    entry = out['line_a_b']
    assert entry['cost_flow_cap'] == {'data': 450, 'index': 'monetary', 'dims': 'costs'}
    assert entry['cost_flow_out']['data'] == 0.002


def test_storage_ratio_equals_maps_to_min_and_max():
    w = []
    out = t07.translate_constraints({'energy_cap_per_storage_cap_equals': 0.01}, 'storage', w)
    assert out == {'flow_cap_per_storage_cap_min': 0.01, 'flow_cap_per_storage_cap_max': 0.01}
    assert w == []


def test_resource_cap_equals_maps_to_source_cap():
    out = t07.translate_constraints({'resource_cap_equals': 6e6}, 'supply_plus', [])
    assert out == {'source_cap_min': 6e6, 'source_cap_max': 6e6}


def _pv_model(location_cfg):
    return [{'name': 'pv', 'essentials': {'parent': 'supply_plus', 'carrier_out': 'electricity'},
             'constraints': {'force_resource': True, 'resource_unit': 'energy_per_cap'}}], \
        [{'name': 'R1', 'techs': {'pv': location_cfg}}]


def test_tech_force_resource_applies_to_a_location_resource():
    techs, locs = _pv_model({'constraints': {'resource': 'file=pv.csv'}})
    nodes = t07.build_nodes_07(locs, {}, techs, [])
    assert nodes['r1']['techs']['pv']['__resource_file__']['param'] == 'source_use_equals'


def test_location_force_resource_beats_the_tech():
    techs, locs = _pv_model({'constraints': {'resource': 'file=pv.csv', 'force_resource': False}})
    nodes = t07.build_nodes_07(locs, {}, techs, [])
    assert nodes['r1']['techs']['pv']['__resource_file__']['param'] == 'source_use_max'


def test_location_costs_are_translated():
    techs, locs = _pv_model({'constraints': {'energy_cap_max': 10},
                             'costs': {'monetary': {'energy_cap': 700}}})
    w = []
    nodes = t07.build_nodes_07(locs, {}, techs, w)
    assert nodes['r1']['techs']['pv']['cost_flow_cap']['data'] == 700
    assert not [x for x in w if 'costs' in x]


def test_override_location_resource_keeps_the_tech_force():
    out = t07.translate_override_07(
        {'locations': {'R1': {'techs': {'pv': {'constraints': {'resource': 'file=pv2.csv'}}}}}},
        {'pv': 'supply_plus'}, [], 'o', {}, {'pv': True})
    assert out['nodes']['r1']['techs']['pv']['__resource_file__']['param'] == 'source_use_equals'


# ── dropped keys are limitations ───────────────────────────────────────────────

def test_dropped_parameter_issues_group_by_key_and_list_every_place():
    lines = ["a: unknown 0.6 parameter 'x' — dropped", "b: unknown 0.6 parameter 'x' — dropped",
             "r1.c: unknown 0.6 parameter 'y' — dropped"]
    issues = diag.dropped_parameter_issues('Calliope 0.7', lines)
    assert [(i['items'], i['count']) for i in issues] == [(['a', 'b'], 2), (['r1.c'], 1)]
    assert all(diag._is_limitation(i) for i in issues)
    assert "'x'" in issues[0]['message']


def test_pypsa_lists_the_keys_it_does_not_carry():
    m = json.loads(REF.read_text())
    m['technologies'][1]['constraints']['storage_initial'] = 0.5
    m['technologies'][0]['costs']['co2'] = {'om_prod': 0.1}
    m['locations'][0]['techs']['solar_pv'] = {'constraints': {'resource_min_use': 0.1}}
    lines = tpy.untranslated_keys(m)
    assert "battery: parameter 'storage_initial' — dropped" in lines
    assert "solar_pv: cost class 'co2' — dropped" in lines
    assert "north.solar_pv: parameter 'resource_min_use' — dropped" in lines
    assert not [x for x in lines if 'energy_cap' in x or 'lifetime' in x]


# ── PyPSA translation ──────────────────────────────────────────────────────────

def test_pypsa_spec_has_systemwide_and_storage_ratio():
    m = json.loads(REF.read_text())
    m['technologies'][0]['constraints']['energy_cap_max_systemwide'] = 1500
    m['locations'][1]['techs']['solar_pv'] = None
    m['technologies'][1]['constraints']['energy_cap_per_storage_cap_max'] = 0.25
    spec, _ = tpy.translate_model(m)
    (sw,) = spec['systemwide']
    assert sw['max'] == 1500 and sw['min'] is None
    assert {name for _, name, _ in sw['terms']} == {'north::solar_pv', 'south::solar_pv'}
    (ratio,) = spec['storage_ratios']
    assert ratio == {'store': 'north::battery', 'link': 'north::battery::discharge',
                     'coef': 0.95, 'min': None, 'max': 0.25}


# ── solves ─────────────────────────────────────────────────────────────────────

EXPORT = 50.0   # kW the optional export sink may take each hour


def _export_model(time_resolution=None):
    """Reference model plus an optional export sink (scalar resource) that pays well, so it
    always runs at its limit: over a week that is EXPORT x 168 kWh at any time resolution."""
    m = json.loads(REF.read_text())
    m['modelConfig']['solverOptions'] = {'method': 'ipm', 'crossover': 'on'}
    if time_resolution:
        m['modelConfig']['timeResolution'] = time_resolution
    m['technologies'] += [
        {'name': 'gas', 'essentials': {'parent': 'supply', 'carrier_out': 'electricity'},
         'constraints': {'energy_cap_max': 5000, 'lifetime': 25, 'energy_prod': True},
         'costs': {'monetary': {'om_prod': 0.05}}},
        {'name': 'el_export', 'essentials': {'parent': 'demand', 'carrier_in': 'electricity'},
         'constraints': {'resource': -EXPORT, 'force_resource': False},
         'costs': {'monetary': {'om_con': -0.2}}},
    ]
    m['locations'][0]['techs'].update({'gas': None, 'el_export': None})
    # every engine applies a location's demandProfile to all its demand techs (0.6.8 runner
    # convention), so the node with the sink takes its demand from the scalar resource instead
    m['locations'][0].pop('demandProfile')
    return m


def _check_export_run(res, scenario):
    assert res['termination_condition'] == 'optimal', scenario
    exported = sum(v for k, v in res['consumption'].items() if '::el_export::' in k)
    assert exported == pytest.approx(EXPORT * 168, rel=1e-4), scenario     # A3: scaled at 3H
    assert not [k for k in res['generation'] if 'el_export' in k]          # C2
    assert res['costs_by_tech']['el_export'] < 0                           # C1
    assert sum(res['costs_by_tech'].values()) == pytest.approx(res['objective'], rel=1e-6)
    assert res['units']['dispatch'] == 'P h per timestep'                  # C4
    assert len(res['units']['timestep_hours']) == len(res['timestamps'])


@pytest.mark.parametrize('resolution', [None, '3H'])
def test_calliope07_scalar_sink_scaled_and_contract(tmp_path, resolution):
    calliope = pytest.importorskip('calliope')
    if not calliope.__version__.startswith('0.7'):
        pytest.skip('needs the Calliope 0.7 venv')
    import calliope07_runner
    res = calliope07_runner.run_model(_export_model(resolution), str(tmp_path), lambda _: None)
    _check_export_run(res, resolution)
    assert res['units']['timestep_hours'][0] == (3.0 if resolution else 1.0)
    assert res['storage_capacities']['north::battery'] >= 0                # C3
    assert [i for i in res['limitations'] if "'energy_prod'" in i['message']]  # A6
    assert not [k for k in res['tech_parents'] if k.startswith('grid_link_')]  # C5


@pytest.mark.parametrize('resolution', [None, '3H'])
def test_pypsa_scalar_sink_and_contract(tmp_path, resolution):
    pytest.importorskip('pypsa')
    import pypsa_runner
    res = pypsa_runner.run_model(_export_model(resolution), str(tmp_path), lambda _: None)
    _check_export_run(res, resolution)
    assert 'north::battery' in res['storage_capacities']


def _pypsa_run(tmp_path, m):
    pytest.importorskip('pypsa')
    import pypsa_runner
    res = pypsa_runner.run_model(m, str(tmp_path), lambda _: None)
    assert res['termination_condition'] == 'optimal'
    return res


def test_pypsa_systemwide_cap_binds(tmp_path):
    m = _export_model()
    # free gas at both nodes, capped at 120 kW in total: without the cap it would cover all demand
    m['technologies'][-2]['costs']['monetary']['om_prod'] = 0.0
    m['technologies'][-2]['constraints']['energy_cap_max_systemwide'] = 120
    m['locations'][1]['techs']['gas'] = None
    res = _pypsa_run(tmp_path, m)
    total = sum(v for k, v in res['capacities'].items() if k.endswith('::gas'))
    assert total == pytest.approx(120, rel=1e-4)
    assert not [i for i in res['limitations'] if 'systemwide' in i['message']]


def test_pypsa_storage_ratio_fixes_energy_capacity(tmp_path):
    m = _export_model()
    battery = m['technologies'][1]
    battery['constraints'].pop('storage_cap_max')
    battery['constraints']['energy_cap_per_storage_cap_equals'] = 0.01   # 100 hours
    battery['costs']['monetary']['storage_cap'] = 0
    res = _pypsa_run(tmp_path, m)
    power, energy = res['capacities']['north::battery'], res['storage_capacities']['north::battery']
    assert energy == pytest.approx(power / 0.01, rel=1e-4, abs=1e-3)
