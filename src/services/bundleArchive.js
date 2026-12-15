// scenario_bundle.json: a model's scenario bundle inside every exported archive.
// `oekg` is exactly what the OEP API takes; `tempo` holds what the OEP shape has no place for.
import { BASE_KEY, bundleForModel, toOekgPayload, fromOekgBundle, trustedOepLink } from './scenarioBundle';

export const BUNDLE_FILE = 'scenario_bundle.json';

// A run that belongs to a scenario: succeeded, not an override run and not a Scenario Studio variant.
export const isScenarioRun = (j) => Boolean(j.result?.provenance) && j.status !== 'failed' && j.result?.success !== false && !j.result.provenance.override
  && j.result.provenance.source !== 'scenario_studio';

export function bundleFile(model, completedJobs = []) {
  const bundle = bundleForModel(model);
  const keys = new Set(bundle.scenarios.map(s => s.key).filter(Boolean));
  return {
    format: 'tempo-scenario-bundle/1',
    oekg: toOekgPayload(bundle, { replace: Boolean(bundle.oep) }),
    oep: bundle.oep,
    tempo: {
      scenarioKeys: Object.fromEntries(bundle.scenarios.filter(s => s.key && s.acronym).map(s => [s.acronym, s.key])),
      runs: completedJobs.filter(isScenarioRun).map(j => j.result.provenance)
        .filter(p => p.modelId === model.id && keys.has(p.scenario ?? BASE_KEY)),
    },
  };
}

export function addBundleToZip(zip, model, completedJobs) {
  zip.file(BUNDLE_FILE, JSON.stringify(bundleFile(model, completedJobs), null, 2));
}

/** The bundle stored in an archive, or null. Accepts the file at any folder depth. */
export async function readBundleFromZip(zip) {
  const entry = Object.values(zip.files).find(f => !f.dir && f.name.split('/').pop() === BUNDLE_FILE);
  if (!entry) return null;
  try {
    const file = JSON.parse(await entry.async('string'));
    const bundle = fromOekgBundle(file.oekg || {});
    const keys = file.tempo?.scenarioKeys || {};
    return { ...bundle, oep: trustedOepLink(file.oep), scenarios: bundle.scenarios.map(s => ({ ...s, key: keys[s.acronym] ?? null })) };
  } catch (e) {
    console.warn('scenario_bundle.json ignored:', e.message);
    return null;
  }
}
