/* global __APP_VERSION__ */
// Run provenance: what is needed to repeat a run and to check that a rerun used the same
// input. Stored on the result (result.provenance) so it survives the backend's completed_runs.
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : null;

/** JSON with keys sorted at every depth, so equal payloads hash equally. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(v => canonicalJson(v === undefined ? null : v)).join(',')}]`;
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort().filter(k => value[k] !== undefined && typeof value[k] !== 'function');
    return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export async function sha256Hex(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const buf = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * What the solve sees: the model without its identity (id, timestamps), study metadata
 * (bundle, description) and the parsed copy of series that still carry their csvContent.
 */
export function solveInput(modelData) {
  const rest = { ...(modelData || {}) };
  for (const k of ['id', 'createdAt', 'updatedAt']) delete rest[k];
  if (rest.metadata && typeof rest.metadata === 'object') {
    rest.metadata = { ...rest.metadata };
    delete rest.metadata.bundle;
    delete rest.metadata.description;
  }
  if (Array.isArray(rest.timeSeries)) {
    rest.timeSeries = rest.timeSeries.map(ts => {
      if (!ts || typeof ts !== 'object' || !ts.csvContent) return ts;
      const keep = { ...ts };
      for (const k of ['data', 'columns', 'statistics']) delete keep[k];
      return keep;
    });
  }
  return rest;
}

/** Stamp for one run of `modelData` (the exact /run payload). */
export async function buildProvenance({ modelData, modelId = null, framework, solver, scenario = null, override = null, source = 'run' }) {
  const bytes = new TextEncoder().encode(canonicalJson(solveInput(modelData)));
  const mc = modelData.modelConfig || {};
  return {
    schema: 'tempo-run-provenance/1',
    tempoVersion: APP_VERSION,
    modelId,
    modelName: modelData.name ?? null,
    framework,
    calliopeVersion: framework?.startsWith('calliope') ? (mc.calliopeVersion ?? null) : null,
    solver: solver ?? modelData.solver ?? null,
    solverOptions: mc.solverOptions ?? null,
    scenario,
    override,
    timeWindow: { startDate: mc.startDate ?? null, endDate: mc.endDate ?? null },
    source,
    inputSha256: await sha256Hex(bytes),
    inputBytes: bytes.length,
    createdAt: new Date().toISOString(),
  };
}

export const withProvenance = (result, provenance) => (provenance ? { ...result, provenance } : result);
