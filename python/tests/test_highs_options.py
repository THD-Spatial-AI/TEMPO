"""
HiGHS solver options for the Calliope 0.7 and PyPSA engines: the UI options map to native
HiGHS names with the 0.6.8 default tolerances, and reach HiGHS on every solve path (0.7
highspy, 0.7 `highs` CLI via an options file, PyPSA via linopy), log file included.

    <calliope07-venv>/python -m pytest python/tests/test_highs_options.py -v
    <pypsa-venv>/python -m pytest python/tests/test_highs_options.py -v
"""
import json
import re
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent.parent))

import engine_common as ec  # noqa: E402

REF = Path(__file__).parent.parent.parent / 'scripts' / 'reference_model.json'
UI_OPTS = {'method': 'ipm', 'crossover': 'off'}
LP = """Minimize
 obj: 2 x1 + 3 x2
Subject To
 c1: x1 + x2 >= 4
 c2: x1 <= 3
End
"""


def _assert_ipx_without_crossover(log_path):
    text = Path(log_path).read_text()
    assert text.strip(), 'HiGHS log file is empty'
    assert 'IPX' in text
    assert re.search(r'Status crossover:\s+not run', text)


def test_ui_options_map_to_native_highs_names_over_068_defaults():
    opts = ec.highs_solver_options({**UI_OPTS, 'logFile': 'h.log', 'threads': '4',
                                    'dualTol': 1e-7, 'timeLimit': '', 'bogus': 1})
    assert opts == {'solver': 'ipm', 'run_crossover': 'off', 'log_file': 'h.log', 'threads': 4,
                    'mip_rel_gap': 1e-3, 'primal_feasibility_tolerance': 1e-6,
                    'dual_feasibility_tolerance': 1e-7, 'ipm_optimality_tolerance': 1e-6}


def test_calliope07_maps_highs_options():
    r = pytest.importorskip('calliope07_runner')
    assert r._SOLVER_OPTION_MAP['highs'] == ec.HIGHS_OPTION_MAP
    assert r._SOLVER_OPTION_DEFAULTS['highs'] == ec.HIGHS_OPTION_DEFAULTS


def _solve_07(tmp_path, which):
    pytest.importorskip('highspy')
    import calliope07_runner as r
    lp, sol, log_file = tmp_path / 'm.lp', tmp_path / 'm.sol', tmp_path / 'highs.log'
    lp.write_text(LP)
    logs = []
    opts = ec.highs_solver_options({**UI_OPTS, 'logFile': str(log_file)})
    opts['presolve'] = 'off'    # presolve alone solves this toy LP, so IPX would never run
    r._solve_lp_with_highs(str(lp), str(sol), opts, logs.append, which=which)
    status, _, objective, _ = r._parse_highs_solution(sol.read_text())
    assert status == 'optimal' and objective == pytest.approx(9.0)
    _assert_ipx_without_crossover(log_file)
    return logs


def test_calliope07_highspy_path_writes_log_file(tmp_path):
    logs = _solve_07(tmp_path, which=lambda n: None)
    line = next(l for l in logs if 'highspy path' in l)
    assert 'solver=ipm' in line and 'run_crossover=off' in line and 'log_file=' in line


FAKE_CLI = '''
import sys, highspy
a = dict(zip(sys.argv[1::2], sys.argv[2::2]))
h = highspy.Highs()
assert h.readOptions(a['--options_file']) == highspy.HighsStatus.kOk, 'bad options file'
h.readModel(a['--model_file']); h.run(); h.writeSolution(a['--solution_file'], 0)
'''


def test_calliope07_cli_path_passes_options_file(tmp_path):
    """Stand-in `highs` CLI: it loads the options file with HiGHS's own reader, so a file
    HiGHS can't parse fails the test. (The real CLI reads it with the same reader.)"""
    script = tmp_path / 'fake_highs.py'
    script.write_text(FAKE_CLI)
    if sys.platform == 'win32':
        exe = tmp_path / 'highs.bat'
        exe.write_text(f'@"{sys.executable}" "{script}" %*\n')
    else:
        exe = tmp_path / 'highs'
        exe.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{script}" "$@"\n')
        exe.chmod(0o755)
    logs = _solve_07(tmp_path, which=lambda n: str(exe))
    line = next(l for l in logs if 'options file' in l)
    assert 'CLI' in line and 'solver=ipm' in line and 'run_crossover=off' in line
    text = (tmp_path / 'highs_options.txt').read_text()
    assert 'solver = ipm' in text and 'ipm_optimality_tolerance = 1e-06' in text


def _ref_model(log_file):
    m = json.loads(REF.read_text())
    m['modelConfig']['solverOptions'] = {**UI_OPTS, 'logFile': str(log_file)}
    return m


def test_calliope07_run_model_options_reach_highs(tmp_path):
    calliope = pytest.importorskip('calliope')
    if not calliope.__version__.startswith('0.7'):
        pytest.skip('needs the Calliope 0.7 venv')
    import calliope07_runner as r
    log_file = tmp_path / 'highs.log'
    logs = []
    res = r.run_model(_ref_model(log_file), str(tmp_path), logs.append)
    assert res['termination_condition'] == 'optimal'
    _assert_ipx_without_crossover(log_file)
    assert any('highspy path' in l or '[HiGHS] CLI' in l for l in logs)


def test_pypsa_run_model_options_reach_highs(tmp_path):
    pytest.importorskip('pypsa')
    import pypsa_runner
    log_file = tmp_path / 'highs.log'
    logs = []
    res = pypsa_runner.run_model(_ref_model(log_file), str(tmp_path), logs.append)
    assert res['termination_condition'] == 'optimal'
    _assert_ipx_without_crossover(log_file)
    line = next(l for l in logs if 'HiGHS options' in l)
    assert 'solver=ipm' in line and 'output_flag=True' in line

