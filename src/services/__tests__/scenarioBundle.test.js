import { describe, it, expect } from 'vitest';
import { BASE_KEY, emptyBundle, toAcronym, deriveScenarios, syncScenarios, bundleForModel, validateBundle, toOekgPayload, fromOekgBundle, bundlePageUrl, mergeOepIds, adoptLocalKeys, unlinkOep } from '../scenarioBundle';

const model = {
  id: 'm1',
  name: 'Arica 2030',
  scenarios: { high_re: 'override_a', low_cost: 'override_b' },
  metadata: { country: 'Chile', modelConfig: { startDate: '2030-01-01', endDate: '2031-06-30' } },
};

describe('toAcronym', () => {
  it('upper-cases, strips accents and joins words with dashes', () => {
    expect(toAcronym('Región de Arica 2030')).toBe('REGION-DE-ARICA-2030');
    expect(toAcronym('high_re')).toBe('HIGH-RE');
    expect(toAcronym('')).toBe('');
  });
});

describe('deriveScenarios', () => {
  it('base model plus one scenario per model scenario, with window years and the country as region', () => {
    const s = deriveScenarios(model);
    expect(s.map(x => x.key)).toEqual([BASE_KEY, 'high_re', 'low_cost']);
    expect(s.map(x => x.acronym)).toEqual(['ARICA-2030', 'HIGH-RE', 'LOW-COST']);
    expect(s[1].years).toEqual([2030, 2031]);
    expect(s[1].studyRegions).toEqual([{ iri: null, label: 'Chile' }]);
    expect(s[0].datasets).toEqual([]);
  });
});

describe('syncScenarios', () => {
  it('keeps user edits, adds new model scenarios and flags removed ones as orphans', () => {
    const edited = { ...deriveScenarios(model)[1], label: 'High renewables' };
    const gone = { ...deriveScenarios(model)[2], key: 'old_one', acronym: 'OLD-ONE' };
    const manual = { ...deriveScenarios(model)[2], key: null, acronym: 'MANUAL' };
    const out = syncScenarios({ ...emptyBundle(), scenarios: [edited, gone, manual] }, model);
    expect(out.scenarios.find(s => s.key === 'high_re').label).toBe('High renewables');
    expect(out.scenarios.find(s => s.key === 'old_one').orphan).toBe(true);
    expect(out.scenarios.find(s => s.acronym === 'MANUAL').orphan).toBeUndefined();
    expect(out.scenarios.map(s => s.key)).toEqual(expect.arrayContaining([BASE_KEY, 'low_cost']));
  });

  it('re-attaches pulled scenarios (key null) to model scenarios by acronym', () => {
    const pulled = { ...deriveScenarios(model)[1], key: null, oepUid: 'u1' };
    const out = syncScenarios({ ...emptyBundle(), scenarios: [pulled] }, model);
    const s = out.scenarios.filter(x => x.acronym === 'HIGH-RE');
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ key: 'high_re', oepUid: 'u1' });
  });
});

describe('bundleForModel', () => {
  it('prefills from the model when nothing is stored', () => {
    const b = bundleForModel(model);
    expect(b).toMatchObject({ label: 'Arica 2030', acronym: 'ARICA-2030', models: [{ label: 'Arica 2030', iri: null }] });
    expect(b.frameworks).toEqual([{ label: 'Calliope 0.6.8', iri: null }]);
    expect(b.scenarios).toHaveLength(3);
  });

  it('a stored bundle wins over the prefill', () => {
    const stored = { ...emptyBundle(), label: 'My study', acronym: 'MY', scenarios: [] };
    const b = bundleForModel({ ...model, metadata: { ...model.metadata, bundle: stored } });
    expect(b.label).toBe('My study');
    expect(b.scenarios).toHaveLength(3);
  });

  it('names the 0.7 framework for 0.7 models', () => {
    const m07 = { ...model, metadata: { ...model.metadata, modelConfig: { calliopeVersion: '0.7.0' } } };
    expect(bundleForModel(m07).frameworks).toEqual([{ label: 'Calliope 0.7', iri: null }]);
  });
});

const full = () => ({
  ...emptyBundle(),
  label: 'Arica study', acronym: 'ARICA', abstract: 'A test.',
  organisations: [{ iri: null, label: 'THD' }],
  sectors: ['https://openenergyplatform.org/ontology/oeo/OEO_S'],
  technologies: ['https://openenergyplatform.org/ontology/oeo/OEO_T'],
  descriptors: ['https://openenergyplatform.org/ontology/oeo/OEO_D'],
  sectorDivisions: ['https://openenergyplatform.org/ontology/oeo/OEO_V'],
  scenarios: [{
    key: 'high_re', label: 'High RE', acronym: 'HIGH-RE', abstract: '', studyRegions: [{ iri: null, label: 'Chile' }],
    interactingRegions: [], years: [2030], scenarioTypes: ['https://openenergyplatform.org/ontology/oeo/OEO_C'], oepUid: 's-uid',
    datasets: [{ type: 'input', ref: 'table', name: 'arica_demand', url: null }],
  }],
  studyReports: [{ label: 'Report', doi: null, publicationDate: '2026-12-01', authors: [{ iri: null, label: 'R. Miranda' }], reference: null, oepUid: 'r-uid' }],
});

describe('validateBundle', () => {
  it('an empty bundle has the six critical OEP requirements', () => {
    const paths = validateBundle(emptyBundle()).filter(i => i.severity === 'critical').map(i => i.path);
    expect(paths).toEqual(['label', 'acronym', 'sectors', 'technologies', 'descriptors', 'sectorDivisions']);
  });

  it('a complete bundle has no issues', () => {
    expect(validateBundle(full())).toEqual([]);
  });

  it('each scenario needs a scenario type', () => {
    const b = full();
    b.scenarios[0].scenarioTypes = [];
    const hit = validateBundle(b).find(i => i.path === 'scenarios.0.scenarioTypes');
    expect(hit).toMatchObject({ severity: 'critical', message: 'Scenario "High RE" needs at least one scenario type.' });
  });

  it('flags duplicate scenario acronyms, legacy links, off-databus urls and incomplete reports', () => {
    const b = full();
    b.scenarios.push({ ...b.scenarios[0], key: null });
    b.scenarios[0].datasets.push({ type: 'output', ref: null, name: 'old', url: null });
    b.scenarios[0].datasets.push({ type: 'output', ref: 'external', name: 'x', url: 'https://example.org/x' });
    b.studyReports[0].authors = [];
    const issues = validateBundle(b);
    expect(issues.find(i => /share the acronym/.test(i.message)).severity).toBe('critical');
    expect(issues.find(i => /old OEP editor/.test(i.message)).severity).toBe('critical');
    expect(issues.find(i => /databus/.test(i.message)).severity).toBe('warning');
    expect(issues.find(i => /author/.test(i.message)).severity).toBe('critical');
  });
});

describe('toOekgPayload / fromOekgBundle', () => {
  it('create payload uses the API field names and no _meta', () => {
    const p = toOekgPayload(full());
    expect(p).toMatchObject({
      label: 'Arica study', acronym: 'ARICA', organisations: [{ iri: null, label: 'THD' }],
      sectors: ['https://openenergyplatform.org/ontology/oeo/OEO_S'], sector_divisions: ['https://openenergyplatform.org/ontology/oeo/OEO_V'], energy_carriers: [],
    });
    expect(p.scenarios[0]).toMatchObject({
      acronym: 'HIGH-RE', study_regions: [{ iri: null, label: 'Chile' }], years: ['2030-01-01T00:00:00+00:00'],
      datasets: [{ type: 'input', ref: 'table', name: 'arica_demand' }],
    });
    expect(p.study_reports[0]).toMatchObject({ publication_date: '2026-12-01T00:00:00+00:00', authors: [{ iri: null, label: 'R. Miranda' }] });
    expect(JSON.stringify(p)).not.toContain('_meta');
  });

  it('replace payload names existing parts by _meta.uid', () => {
    const p = toOekgPayload(full(), { replace: true });
    expect(p.scenarios[0]._meta).toEqual({ uid: 's-uid' });
    expect(p.study_reports[0]._meta).toEqual({ uid: 'r-uid' });
  });

  it('an OEP read body maps back to the bundle (round trip)', () => {
    const p = toOekgPayload(full(), { replace: true });
    const body = {
      ...p, _meta: { uid: '44444444-4444-4444-8444-444444444444', iri: 'https://openenergyplatform.org/ontology/oekg/44444444-4444-4444-8444-444444444444', version: 4 },
      scenarios: p.scenarios.map(s => ({ ...s, years: ['2030-01-01T01:00:00+01:00'] })),
    };
    const b = fromOekgBundle(body);
    expect(b).toMatchObject({ label: 'Arica study', acronym: 'ARICA', abstract: 'A test.' });
    expect(b.scenarios[0]).toMatchObject({ key: null, acronym: 'HIGH-RE', years: [2030], oepUid: 's-uid' });
    expect(b.scenarios[0].datasets).toEqual([{ type: 'input', ref: 'table', name: 'arica_demand', url: null }]);
    expect(b.studyReports[0]).toMatchObject({ publicationDate: '2026-12-01', oepUid: 'r-uid' });
    expect(b.oep).toEqual({ uid: '44444444-4444-4444-8444-444444444444', iri: body._meta.iri, version: '4', url: bundlePageUrl('44444444-4444-4444-8444-444444444444') });
  });
});

describe('review fixes', () => {
  it('replace payload still sends legacy links so the API refuses them', () => {
    const b = full();
    b.scenarios[0].datasets.push({ type: 'output', ref: null, name: 'old', url: null });
    const p = toOekgPayload(b, { replace: true });
    expect(p.scenarios[0].datasets).toContainEqual({ type: 'output', ref: null, name: 'old' });
  });

  it('never re-attaches a manual scenario to a model scenario', () => {
    const manual = { ...deriveScenarios(model)[1], key: null, oepUid: null };
    const out = syncScenarios({ ...emptyBundle(), scenarios: [manual] }, model);
    expect(out.scenarios.filter(s => s.key === null)).toHaveLength(1);
    expect(out.scenarios.map(s => s.key)).toContain('high_re');
  });

  it('acronyms: truncation leaves no trailing dash, non-Latin names and collisions stay valid', () => {
    expect(toAcronym('abcdefghijklmnopqrstuvwxyz ab cd')).not.toMatch(/-$/);
    const m = { ...model, name: '北京', scenarios: { high_re: 'a', 'High RE': 'b' } };
    const acr = deriveScenarios(m).map(s => s.acronym);
    expect(acr).toEqual(['S1', 'HIGH-RE', 'HIGH-RE-2']);
  });

  it('invents no years when the window is the default', () => {
    const m = { id: 'x', name: 'N', metadata: {}, timeSeries: [] };
    expect(deriveScenarios(m)[0].years).toEqual([]);
  });

  it('empty publication date is null and a malformed one is critical', () => {
    const b = full();
    b.studyReports[0].publicationDate = '';
    expect(toOekgPayload(b).study_reports[0].publication_date).toBeNull();
    b.studyReports[0].publicationDate = '12/01/2026';
    expect(validateBundle(b).some(i => i.severity === 'critical' && /date/.test(i.message))).toBe(true);
  });

  it('reads years in the OEP local timezone and a missing version as null', () => {
    const body = { ...toOekgPayload(full()), _meta: { uid: '44444444-4444-4444-8444-444444444444' }, scenarios: [{ ...toOekgPayload(full()).scenarios[0], years: ['2029-12-31T23:00:00+00:00'] }] };
    const b = fromOekgBundle(body);
    expect(b.scenarios[0].years).toEqual([2030]);
    expect(b.oep.version).toBeNull();
  });

  it('an old stored bundle with missing fields passes through without throwing', () => {
    const stored = { label: 'Old', sectors: null, scenarios: [{ key: 'high_re', label: 'H', acronym: 'HIGH-RE' }], studyReports: [{ label: 'R', publicationDate: '2026-01-01' }] };
    const b = bundleForModel({ ...model, metadata: { ...model.metadata, bundle: stored } });
    expect(() => { validateBundle(b); toOekgPayload(b, { replace: true }); }).not.toThrow();
    expect(b.sectors).toEqual([]);
  });
});

describe('mergeOepIds', () => {
  it('takes scenario uids by acronym and report uids by title from the OEP reply', () => {
    const b = full();
    b.scenarios[0].oepUid = null;
    b.studyReports[0].oepUid = null;
    const body = { scenarios: [{ acronym: 'HIGH-RE', _meta: { uid: 'new-s' } }], study_reports: [{ label: 'Report', _meta: { uid: 'new-r' } }] };
    const out = mergeOepIds(b, body);
    expect(out.scenarios[0].oepUid).toBe('new-s');
    expect(out.studyReports[0].oepUid).toBe('new-r');
    expect(out.scenarios[0].key).toBe('high_re');
  });
});

describe('adoptLocalKeys', () => {
  it('gives a pulled scenario the key of the local one with the same OEP id, whatever its acronym', () => {
    const local = { scenarios: [{ key: 'high_re', acronym: 'HIGH-RE', oepUid: 'u1' }] };
    const pulled = { scenarios: [{ key: null, acronym: 'RENAMED', oepUid: 'u1' }, { key: null, acronym: 'X', oepUid: 'u2' }] };
    const out = adoptLocalKeys(pulled, local);
    expect(out.scenarios[0].key).toBe('high_re');
    expect(out.scenarios[1].key).toBeNull();
  });
});

describe('null nested fields', () => {
  it('a scenario with datasets: null passes bundleForModel and validateBundle', () => {
    const stored = { label: 'Old', scenarios: [{ key: 'high_re', label: 'H', acronym: 'HIGH-RE', datasets: null, years: null }] };
    const b = bundleForModel({ ...model, metadata: { ...model.metadata, bundle: stored } });
    expect(() => validateBundle(b)).not.toThrow();
    expect(b.scenarios[0].datasets).toEqual([]);
  });
});

describe('duplicate report titles', () => {
  it('are a critical issue, since report uids are matched by title', () => {
    const b = full();
    b.studyReports.push({ ...b.studyReports[0], oepUid: null });
    const issues = validateBundle(b);
    expect(issues.some(i => i.severity === 'critical' && i.message === 'Two reports share the title Report.')).toBe(true);
  });
});

describe('unlinkOep', () => {
  it('forgets the OEP link and every nested uid', () => {
    const b = { ...emptyBundle(), oep: { uid: 'u' }, scenarios: [{ acronym: 'A', oepUid: 'x' }], studyReports: [{ label: 'R', oepUid: 'y' }] };
    expect(unlinkOep(b)).toMatchObject({ oep: null, scenarios: [{ acronym: 'A', oepUid: null }], studyReports: [{ label: 'R', oepUid: null }] });
  });
});

describe('fromOekgBundle link', () => {
  it('drops a non-UUID uid', () => {
    expect(fromOekgBundle({ _meta: { uid: 'nope' } }).oep).toBeNull();
    expect(fromOekgBundle({ _meta: { uid: '11111111-1111-4111-8111-111111111111', version: 2 } }).oep.url).toBe(bundlePageUrl('11111111-1111-4111-8111-111111111111'));
  });
});
