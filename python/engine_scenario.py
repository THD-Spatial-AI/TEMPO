"""
engine_scenario.py
------------------
Engine-side scenario / override resolution for the runners that have no native
Calliope override mechanism (PyPSA). Python twin of src/services/scenarioResolver.js:
a payload's `scenario` (or comma-joined `override` names) is expanded against
`scenarios`, and each override's dotted keys are applied to a copy of the internal
model, which is then translated as a concrete model.

Supported keys:
  model.subset_time                                   → modelConfig.startDate / endDate
  model.time (function: resample)                     → modelConfig.timeResolution
  model.<key>                                         → modelConfig.<key>
  techs.<t>.exists: false                             → tech removed from every location / link
  techs.<t>.constraints.<p>, techs.<t>.costs.monetary.<p>
  locations.<l>[,<l2>…].techs.<t>.exists: false       → tech removed at that location
  locations.<l>[,<l2>…].techs.<t>.constraints.<p> / .costs.monetary.<p>
Anything else is logged as a warning naming the key; nothing is dropped silently.
"""

from __future__ import annotations

import copy

from engine_common import contract_id


def expand_scenario(name, scenarios: dict, seen: frozenset = frozenset()) -> list:
    """Override names a scenario (or comma-joined override names) applies, in order."""
    out = []
    for part in (p.strip() for p in str(name or '').split(',')):
        sc = scenarios.get(part)
        if not part:
            continue
        if sc is None or part in seen:
            out.append(part)
            continue
        for item in (sc if isinstance(sc, list) else str(sc).split(',')):
            item = str(item).strip()
            out += [item] if item == part else expand_scenario(item, scenarios, seen | {part})
    return list(dict.fromkeys(out))


def flatten_override(override, prefix='', out=None) -> dict:
    """Nested (imported YAML) and dotted-key overrides → {dotted.key: value}."""
    out = {} if out is None else out
    for k, v in (override or {}).items():
        if k == '_meta':
            continue
        key = f"{prefix}.{k}" if prefix else str(k)
        if isinstance(v, dict) and v:
            flatten_override(v, key, out)
        else:
            out[key] = v
    return out


def _find(items, name, location=False):
    """Item whose name matches exactly, else by Calliope contract id (case / punctuation)."""
    items = items or []
    for it in items:
        if it.get('name') == name:
            return it
    cid = contract_id(name, location=location)
    for it in items:
        if contract_id(it.get('name') or '', location=location) == cid:
            return it
    return None


def _set_param(cfg: dict, section: str, param: str, value):
    if section == 'constraints':
        cfg.setdefault('constraints', {})[param] = value
    else:
        cfg.setdefault('costs', {}).setdefault('monetary', {})[param] = value


def _param_path(rest):
    """['constraints', p…] / ['costs', 'monetary', p…] → (section, param) or None."""
    if len(rest) >= 2 and rest[0] == 'constraints':
        return 'constraints', '.'.join(rest[1:])
    if len(rest) >= 3 and rest[0] == 'costs' and rest[1] == 'monetary':
        return 'costs', '.'.join(rest[2:])
    return None


def _remove_tech(model, tech_name, loc=None):
    """Drop a tech from one location (loc given) or from every location and link."""
    locs = [loc] if loc is not None else (model.get('locations') or [])
    hits = 0
    for lc in locs:
        techs = lc.get('techs') or {}
        for key in [k for k in techs if k == tech_name or contract_id(k) == contract_id(tech_name)]:
            techs.pop(key)
            hits += 1
    if loc is None:
        links = model.get('links') or []
        kept = [lk for lk in links if contract_id(lk.get('tech') or '') != contract_id(tech_name)]
        hits += len(links) - len(kept)
        model['links'] = kept
    return hits


def _apply_key(model, key, value, log, warn):
    parts = key.split('.')
    mc = model.setdefault('modelConfig', {})

    if parts[0] == 'model':
        if parts[1:] == ['subset_time']:
            if isinstance(value, (list, tuple)) and len(value) >= 2:
                mc['startDate'], mc['endDate'] = str(value[0])[:10], str(value[1])[:10]
                return log(f"{key} → modelConfig.startDate/endDate = {mc['startDate']} … {mc['endDate']}")
            return warn(key, 'expected a [start, end] pair')
        if key == 'model.time.function_options.resolution':
            mc['timeResolution'] = str(value)
            return log(f"{key} → modelConfig.timeResolution = {value}")
        if key == 'model.time.function':
            return None if value == 'resample' else warn(key, f"time function '{value}' not supported")
        if len(parts) == 2:
            mc[parts[1]] = value
            return log(f"{key} → modelConfig.{parts[1]} = {value!r}")
        return warn(key, 'not supported outside Calliope')

    if parts[0] == 'techs' and len(parts) >= 3:
        tname = parts[1]
        if parts[2:] == ['exists']:
            if value is False or str(value).lower() == 'false':
                return log(f"{key} → {tname} removed ({_remove_tech(model, tname)} instances)")
            return None
        tech = _find(model.get('technologies'), tname)
        path = _param_path(parts[2:])
        if path is None:
            return warn(key, 'not supported outside Calliope')
        if tech is None:
            return warn(key, f"tech '{tname}' not found")
        _set_param(tech, *path, value)
        return log(f"{key} = {value!r}")

    if parts[0] == 'locations' and len(parts) >= 5 and parts[2] == 'techs':
        tname, rest = parts[3], parts[4:]
        path = _param_path(rest)
        if rest != ['exists'] and path is None:
            return warn(key, 'not supported outside Calliope')
        for lname in (s.strip() for s in parts[1].split(',')):
            loc = _find(model.get('locations'), lname, location=True)
            if loc is None:
                warn(key, f"location '{lname}' not found")
                continue
            if rest == ['exists']:
                if value is False or str(value).lower() == 'false':
                    log(f"{key} → {tname} removed at {lname} ({_remove_tech(model, tname, loc)} instances)")
                continue
            techs = loc.setdefault('techs', {})
            tkey = next((k for k in techs if contract_id(k) == contract_id(tname)), tname)
            cfg = techs.get(tkey) or {}
            techs[tkey] = cfg
            _set_param(cfg, *path, value)
            if path == ('constraints', 'resource') and (loc.get('demandProfile') or {}).get('timeseries'):
                # demandProfile wins over the resource in the translators; the override must win.
                loc.pop('demandProfile')
                log(f"  {lname}: demandProfile dropped so the overridden resource is used")
            log(f"{key.replace(parts[1], lname, 1)} = {value!r}")
        return None

    return warn(key, 'not supported outside Calliope')


def apply_scenario(model_data: dict, log) -> dict:
    """Concrete model for the payload's scenario / override (a deep copy without the
    `scenario` / `override` fields), or model_data unchanged when it names none."""
    active = model_data.get('scenario') or model_data.get('override')
    if not active:
        return model_data
    overrides = model_data.get('overrides') or {}
    names = expand_scenario(active, model_data.get('scenarios') or {})
    model = copy.deepcopy({k: v for k, v in model_data.items() if k not in ('scenario', 'override')})
    log(f"Applying scenario/override '{active}' → overrides: {', '.join(names)}")

    def warn(key, why):
        log(f"WARNING: override key '{key}' not applied ({why})")

    for name in names:
        ov = overrides.get(name)
        if not isinstance(ov, dict):
            log(f"WARNING: override '{name}' not found in the model — skipped")
            continue
        log(f"  override '{name}':")
        for key, value in flatten_override(ov).items():
            _apply_key(model, key, value, lambda m: log(f"    {m}"), warn)
    return model
