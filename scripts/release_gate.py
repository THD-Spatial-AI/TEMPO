#!/usr/bin/env python3
"""
Release gate for engine changes (RQ1 request, section D). Run it before every release.

  1. Build-only audit (scripts/audit_inputs.py): every Calliope 0.6.8 model input must reach the
     Calliope 0.7 model and the PyPSA network. Pass: no difference.
  2. Objective equivalence: each payload is solved on Calliope 0.6.8, Calliope 0.7 and PyPSA with
     the payload's own HiGHS options. Pass: every run optimal, the same number of timesteps, and
     each objective within --obj-tol (relative, default 1e-5) of 0.6.8.

    python scripts/release_gate.py --auto week_full.json week_power.json ...
    python scripts/release_gate.py --python06 ... --python07 ... --python-pypsa ... payload.json

Use payloads where the engines solve the same problem, i.e. none of a run's reported limitations
binds (one week of the Calliope-Italy model, power-only, with and without reserve margin, is the
reference set). A payload may relax one engine with a reason, e.g.
    "_gate": {"pypsa_obj_tol": 2e-3, "why": "ramping limits are not translated to PyPSA"}
or leave it out: "_gate": {"skip": ["pypsa"], "why": "..."}.
Interior point without crossover leaves Calliope 0.6.8 itself ~1e-7 apart between runs (its LP
order follows PYTHONHASHSEED), so a tolerance below that is not meaningful.
"""
import argparse
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from verify_engines import run_engine  # noqa: E402
from audit_inputs import _venv_python  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
ENGINES = (('calliope-0.6.8', 'python06', 'calliope_runner'),
           ('calliope-0.7', 'python07', 'calliope07_runner'),
           ('pypsa', 'python_pypsa', 'pypsa_runner'))
VENVS = {'python06': 'calliope-venv', 'python07': 'calliope07-venv', 'python_pypsa': 'pypsa-venv'}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('payloads', nargs='+')
    ap.add_argument('--auto', action='store_true', help='use the venvs under %%APPDATA%%/TEMPO')
    ap.add_argument('--python06')
    ap.add_argument('--python07')
    ap.add_argument('--python-pypsa')
    ap.add_argument('--obj-tol', type=float, default=1e-5, help='relative objective tolerance vs 0.6.8')
    ap.add_argument('--solver-dir', default=str(REPO / 'solvers' / 'windows'))
    ap.add_argument('--skip-audit', action='store_true')
    args = ap.parse_args()
    py = {k: getattr(args, k) or (_venv_python(VENVS[k]) if args.auto else None) for k in VENVS}
    missing = [k for k, v in py.items() if not v]
    if missing:
        ap.error(f'no python for {missing}: pass --auto or the --python* flags')

    failures = []
    if not args.skip_audit:
        r = subprocess.run([sys.executable, str(REPO / 'scripts' / 'audit_inputs.py'),
                            '--python06', py['python06'], '--python07', py['python07'], *args.payloads])
        if r.returncode:
            failures.append('build-only audit found differences')

    rows = []
    for payload in args.payloads:
        gate = json.loads(Path(payload).read_text(encoding='utf-8')).get('_gate') or {}
        results = {}
        for tag, key, module in ENGINES:
            if tag.split('-')[0] in (gate.get('skip') or []) or tag in (gate.get('skip') or []):
                continue
            results[tag] = run_engine(py[key], module, payload, args.solver_dir)
        ref = results.get('calliope-0.6.8') or {}
        steps = {tag: len(r.get('timestamps') or []) for tag, r in results.items()}
        for tag, r in results.items():
            obj, term = r.get('objective'), r.get('termination_condition')
            rel = None if tag == 'calliope-0.6.8' or obj is None or not ref.get('objective') \
                else (obj - ref['objective']) / abs(ref['objective'])
            tol = gate.get(f"{tag.split('-')[0]}_obj_tol", args.obj_tol)
            ok = term == 'optimal' and steps[tag] == steps.get('calliope-0.6.8', steps[tag]) \
                and (rel is None or abs(rel) <= tol)
            rows.append((Path(payload).name, tag, term, steps[tag], obj, rel, tol, ok))
            if not ok:
                failures.append(f'{Path(payload).name} [{tag}]: {term}, {steps[tag]} timesteps, '
                                f'objective {obj} ({rel if rel is None else f"{rel:+.1e}"} vs 0.6.8, tol {tol:g})')

    print('\n=== OBJECTIVE EQUIVALENCE ===')
    print(f"{'payload':32s} {'engine':16s} {'status':10s} {'steps':>6s} {'objective':>20s} {'vs 0.6.8':>10s}")
    for name, tag, term, n, obj, rel, tol, ok in rows:
        print(f"{name:32s} {tag:16s} {str(term):10s} {n:6d} {obj if obj is None else f'{obj:20,.2f}'} "
              f"{'' if rel is None else f'{rel:+10.1e}'}{'' if ok else '  FAIL'}")
    print('\nRELEASE GATE PASSED' if not failures else '\nRELEASE GATE FAILED:\n  ' + '\n  '.join(failures))
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
