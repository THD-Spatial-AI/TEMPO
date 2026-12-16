// Scenario bundle: study metadata kept with a model at metadata.bundle, in the shape of the
// OEKG scenario-bundle API (openenergyplatform.org/api/v0/scenario-bundles/), camelCased.
// Docs: openenergyplatform.github.io/oeplatform/oeplatform-code/web-api/oekg-api/scenario-bundles/
import { modelTimeWindow } from '../utils/modelTimeWindow';

/** Bundle-scenario key of the model without any scenario applied. */
export const BASE_KEY = '__base__';

export const emptyBundle = () => ({
  label: '', acronym: '', abstract: '',
  contacts: [], organisations: [], funders: [], frameworks: [], models: [],
  descriptors: [], sectorDivisions: [], sectors: [], technologies: [], energyCarriers: [],
  scenarios: [], studyReports: [], oep: null,
});

export const toAcronym = (text) => String(text || '')
  .normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/^-+|-+$/g, '');

function windowYears(model) {
  const { startDate, endDate, source } = modelTimeWindow(model);
  if (source === 'default') return [];
  const a = Number(String(startDate).slice(0, 4));
  const b = Number(String(endDate).slice(0, 4));
  if (!a || !b || b < a) return [];
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

const studyRegions = (model) => {
  const name = model?.metadata?.country;
  return name ? [{ iri: null, label: name }] : [];
};

const newScenario = (key, label, acronym, years, regions) => ({
  key, label, acronym, abstract: '', studyRegions: regions, interactingRegions: [],
  years, scenarioTypes: [], datasets: [], oepUid: null,
});

/** The bundle scenarios a model implies: its base run plus one per model scenario. */
export function deriveScenarios(model) {
  const years = windowYears(model);
  const regions = studyRegions(model);
  const list = [
    newScenario(BASE_KEY, model.name, toAcronym(model.name), years, regions),
    ...Object.keys(model.scenarios || {}).map(k => newScenario(k, k, toAcronym(k), years, regions)),
  ];
  const seen = new Set();
  return list.map((s, i) => {
    const base = s.acronym || `S${i + 1}`;
    let acronym = base;
    for (let n = 2; seen.has(acronym); n++) acronym = `${base}-${n}`;
    seen.add(acronym);
    return { ...s, acronym };
  });
}

/**
 * Bring a bundle's scenarios in line with the model without losing user edits:
 * key-less scenarios matching a model scenario's acronym are re-attached, missing model
 * scenarios are added, and scenarios whose key left the model are flagged `orphan`.
 */
export function syncScenarios(bundle, model) {
  const derived = deriveScenarios(model);
  const derivedKeys = new Set(derived.map(s => s.key));
  const used = new Set(bundle.scenarios.map(s => s.key).filter(Boolean));
  const scenarios = bundle.scenarios.map(raw => {
    const defined = Object.fromEntries(Object.entries(raw).filter(([, v]) => v != null));
    const s = { ...newScenario(null, '', '', [], []), ...defined, key: raw.key ?? null };
    let key = s.key;
    if (!key && s.oepUid && s.acronym) {
      const match = derived.find(d => d.acronym === s.acronym && !used.has(d.key));
      if (match) { key = match.key; used.add(key); }
    }
    const { orphan: _orphan, ...rest } = s;
    return key && !derivedKeys.has(key) ? { ...rest, key, orphan: true } : { ...rest, key };
  });
  const present = new Set(scenarios.map(s => s.key));
  return { ...bundle, scenarios: [...scenarios, ...derived.filter(d => !present.has(d.key))] };
}

const frameworksFor = (model) => {
  const v = String(model?.metadata?.modelConfig?.calliopeVersion || '');
  return [{ label: v.startsWith('0.7') ? 'Calliope 0.7' : 'Calliope 0.6.8', iri: null }];
};

/** The model's bundle: the stored one if any, else prefilled from the model; scenarios synced. */
export function bundleForModel(model) {
  const prefill = {
    ...emptyBundle(),
    label: model.name || '',
    acronym: toAcronym(model.name),
    abstract: model.metadata?.description || '',
    models: [{ label: model.name || '', iri: null }],
    frameworks: frameworksFor(model),
  };
  const stored = Object.fromEntries(Object.entries(model.metadata?.bundle || {}).filter(([, v]) => v != null));
  const merged = { ...prefill, ...stored };
  merged.studyReports = merged.studyReports.map(r => ({
    label: '', doi: null, publicationDate: '', authors: [], reference: null, oepUid: null, ...r,
  }));
  return syncScenarios(merged, model);
}

const OEP_ORIGIN = 'https://openenergyplatform.org';
const DATABUS = 'https://databus.openenergyplatform.org/';

export const bundlePageUrl = (uid) => `${OEP_ORIGIN}/scenario-bundles/id/${uid}`;
export const UID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An OEP link from outside (a file, a response) reduced to what can be trusted, or null. */
export function trustedOepLink(oep) {
  if (!oep || typeof oep !== 'object' || !UID_RE.test(String(oep.uid))) return null;
  const link = {
    uid: oep.uid,
    iri: typeof oep.iri === 'string' && oep.iri.startsWith(`${OEP_ORIGIN}/`) ? oep.iri : null,
    version: /^\d+$/.test(String(oep.version ?? '')) ? String(oep.version) : null,
    url: bundlePageUrl(oep.uid),
  };
  if (typeof oep.publishedAt === 'string') link.publishedAt = oep.publishedAt;
  return link;
}

/** The bundle with no link to a published copy; the next publish creates a new one. */
export const unlinkOep = (bundle) => ({
  ...bundle,
  oep: null,
  scenarios: bundle.scenarios.map(s => ({ ...s, oepUid: null })),
  studyReports: bundle.studyReports.map(r => ({ ...r, oepUid: null })),
});

/**
 * Problems the OEP would refuse (critical) or that lose information (warning), mirroring the
 * API's SHACL rules: a create needs a label, an acronym, at least one sector and one technology.
 */
export function validateBundle(bundle) {
  const issues = [];
  const add = (severity, path, message) => issues.push({ severity, path, message });
  if (!bundle.label?.trim()) add('critical', 'label', 'The study needs a title.');
  if (!bundle.acronym?.trim()) add('critical', 'acronym', 'The study needs an acronym (unique on the OEP).');
  if (!bundle.sectors.length) add('critical', 'sectors', 'Pick at least one sector; the OEP refuses a bundle without one.');
  if (!bundle.technologies.length) add('critical', 'technologies', 'Pick at least one technology; the OEP refuses a bundle without one.');
  if (!bundle.descriptors.length) add('critical', 'descriptors', 'Pick at least one study descriptor; the OEP refuses a bundle without one.');
  if (!bundle.sectorDivisions.length) add('critical', 'sectorDivisions', 'Pick at least one sector division; the OEP refuses a bundle without one.');

  const acronyms = new Set();
  bundle.scenarios.forEach((s, i) => {
    const p = `scenarios.${i}`;
    const name = s.label || s.acronym || `#${i + 1}`;
    if (!s.label?.trim()) add('critical', `${p}.label`, 'Every scenario needs a name.');
    if (!s.acronym?.trim()) add('critical', `${p}.acronym`, `Scenario "${name}" needs an acronym.`);
    else if (acronyms.has(s.acronym)) add('critical', `${p}.acronym`, `Two scenarios share the acronym ${s.acronym}.`);
    acronyms.add(s.acronym);
    if (!s.scenarioTypes.length) add('critical', `${p}.scenarioTypes`, `Scenario "${name}" needs at least one scenario type.`);
    if (s.orphan) add('warning', p, `Scenario "${name}" is no longer in the model.`);
    s.datasets.forEach((d, j) => {
      const dp = `${p}.datasets.${j}`;
      if (!d.ref) add('critical', dp, `"${d.name}" was linked by the old OEP editor and cannot be sent back; remove it and link the table again.`);
      else if (d.ref === 'external') {
        if (!d.url?.startsWith(DATABUS)) add('warning', dp, `External data in "${name}" is accepted only from the OEP databus.`);
      } else if (!d.name?.trim()) add('critical', dp, `A dataset link in "${name}" needs the OEP table or dataset name.`);
    });
  });

  const titles = new Set();
  bundle.studyReports.forEach((r, i) => {
    const p = `studyReports.${i}`;
    if (r.label?.trim()) {
      if (titles.has(r.label)) add('critical', p, `Two reports share the title ${r.label}.`);
      titles.add(r.label);
    }
    const name = r.label || `#${i + 1}`;
    if (!r.label?.trim()) add('critical', p, 'A study report needs a title.');
    if (!r.publicationDate) add('critical', p, `Report "${name}" needs a publication date.`);
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(r.publicationDate)) add('critical', p, `Report "${name}" has a publication date that is not YYYY-MM-DD.`);
    if (!r.authors?.length) add('critical', p, `Report "${name}" needs at least one author.`);
  });
  return issues;
}

const node = (n) => ({ iri: n.iri || null, label: n.label });
const part = (n) => ({ label: n.label, iri: n.iri || null });
const atMidnight = (date) => `${date}T00:00:00+00:00`;
const withUid = (obj, uid, replace) => (replace && uid ? { ...obj, _meta: { uid } } : obj);

const datasetPayload = (d) => (d.ref === 'external'
  ? { type: d.type, ref: 'external', name: d.name || d.url, url: d.url }
  : { type: d.type, ref: d.ref, name: d.name });

/** OEKG API body: a create (ScenarioBundleCreate) or, with replace, a ScenarioBundleReplace. */
export function toOekgPayload(bundle, { replace = false } = {}) {
  return {
    label: bundle.label,
    acronym: bundle.acronym,
    abstract: bundle.abstract || null,
    contacts: bundle.contacts.map(node),
    organisations: bundle.organisations.map(node),
    funders: bundle.funders.map(node),
    frameworks: bundle.frameworks.map(part),
    models: bundle.models.map(part),
    descriptors: [...bundle.descriptors],
    sector_divisions: [...bundle.sectorDivisions],
    sectors: [...bundle.sectors],
    technologies: [...bundle.technologies],
    energy_carriers: [...bundle.energyCarriers],
    scenarios: bundle.scenarios.map(s => withUid({
      label: s.label,
      acronym: s.acronym,
      abstract: s.abstract || null,
      study_regions: s.studyRegions.map(node),
      interacting_regions: s.interactingRegions.map(node),
      years: s.years.map(y => atMidnight(`${y}-01-01`)),
      scenario_types: [...s.scenarioTypes],
      datasets: s.datasets.map(datasetPayload),
    }, s.oepUid, replace)),
    study_reports: bundle.studyReports.map(r => withUid({
      label: r.label,
      doi: r.doi || null,
      publication_date: r.publicationDate ? atMidnight(r.publicationDate) : null,
      authors: r.authors.map(node),
      reference: r.reference || null,
    }, r.oepUid, replace)),
  };
}

const yearOf = (t) => {
  const ms = Date.parse(t);
  return Number.isNaN(ms) ? Number(String(t).slice(0, 4)) : new Date(ms + 14 * 3600e3).getUTCFullYear();
};

const nodes = (list) => (list || []).map(n => ({ iri: n.iri ?? null, label: n.label }));

/** A bundle read from the OEP (or from scenario_bundle.json) as an internal bundle. Keys are null. */
export function fromOekgBundle(body) {
  const meta = body._meta;
  return {
    ...emptyBundle(),
    label: body.label || '',
    acronym: body.acronym || '',
    abstract: body.abstract || '',
    contacts: nodes(body.contacts),
    organisations: nodes(body.organisations),
    funders: nodes(body.funders),
    frameworks: nodes(body.frameworks),
    models: nodes(body.models),
    descriptors: [...(body.descriptors || [])],
    sectorDivisions: [...(body.sector_divisions || [])],
    sectors: [...(body.sectors || [])],
    technologies: [...(body.technologies || [])],
    energyCarriers: [...(body.energy_carriers || [])],
    scenarios: (body.scenarios || []).map(s => ({
      key: null,
      label: s.label || '',
      acronym: s.acronym || '',
      abstract: s.abstract || '',
      studyRegions: nodes(s.study_regions),
      interactingRegions: nodes(s.interacting_regions),
      years: (s.years || []).map(yearOf).filter(Boolean),
      scenarioTypes: [...(s.scenario_types || [])],
      datasets: (s.datasets || []).map(d => ({ type: d.type, ref: d.ref ?? null, name: d.name, url: d.url ?? null })),
      oepUid: s._meta?.uid ?? null,
    })),
    studyReports: (body.study_reports || []).map(r => ({
      label: r.label || '',
      doi: r.doi ?? null,
      publicationDate: String(r.publication_date || '').slice(0, 10),
      authors: nodes(r.authors),
      reference: r.reference ?? null,
      oepUid: r._meta?.uid ?? null,
    })),
    oep: trustedOepLink(meta),
  };
}

/** Store the uids the OEP minted for nested scenarios and reports, so the next replace keeps them. */
export function mergeOepIds(bundle, body) {
  const scen = new Map((body?.scenarios || []).map(s => [s.acronym, s._meta?.uid]));
  const reps = new Map((body?.study_reports || []).map(r => [r.label, r._meta?.uid]));
  return {
    ...bundle,
    scenarios: bundle.scenarios.map(s => ({ ...s, oepUid: scen.get(s.acronym) ?? s.oepUid })),
    studyReports: bundle.studyReports.map(r => ({ ...r, oepUid: reps.get(r.label) ?? r.oepUid })),
  };
}

/** Pulled scenarios keep the model link of the local scenario with the same OEP id, whatever their acronym. */
export function adoptLocalKeys(pulled, local) {
  const keys = new Map((local?.scenarios || []).filter(s => s.oepUid && s.key).map(s => [s.oepUid, s.key]));
  return { ...pulled, scenarios: pulled.scenarios.map(s => (!s.key && keys.has(s.oepUid) ? { ...s, key: keys.get(s.oepUid) } : s)) };
}
