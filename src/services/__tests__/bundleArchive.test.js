import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { BUNDLE_FILE, bundleFile, addBundleToZip, readBundleFromZip } from '../bundleArchive';
import { emptyBundle } from '../scenarioBundle';
import { detectArchiveFormat } from '../archiveFormat';

const model = {
  id: 'm1', name: 'Arica', scenarios: { high_re: 'x' },
  metadata: {
    country: 'Chile', modelConfig: { startDate: '2030-01-01', endDate: '2030-12-31' },
    bundle: { ...emptyBundle(), label: 'Arica study', acronym: 'ARICA', oep: { uid: '11111111-1111-4111-8111-111111111111', iri: 'https://openenergyplatform.org/i', version: '3', url: 'u' } },
  },
};
const jobs = [
  { result: { provenance: { modelId: 'm1', scenario: 'high_re', inputSha256: 'aa' } } },
  { result: { provenance: { modelId: 'other', inputSha256: 'bb' } } },
  { result: {} },
  { status: 'failed', result: { provenance: { modelId: 'm1', inputSha256: 'ff' } } },
  { result: { success: false, provenance: { modelId: 'm1', inputSha256: 'ee' } } },
  { result: { provenance: { modelId: 'm1', inputSha256: 'dd', override: { 'a.b': 1 } } } },
  { result: { provenance: { modelId: 'm1', inputSha256: 'ee', source: 'scenario_studio' } } },
];

describe('bundleFile', () => {
  it('holds the OEKG payload, the OEP link and TEMPO-only extras', () => {
    const f = bundleFile(model, jobs);
    expect(f.format).toBe('tempo-scenario-bundle/1');
    expect(f.oekg).toMatchObject({ label: 'Arica study', acronym: 'ARICA' });
    expect(f.oep.uid).toBe('11111111-1111-4111-8111-111111111111');
    expect(f.tempo.scenarioKeys).toMatchObject({ ARICA: '__base__', 'HIGH-RE': 'high_re' });
    expect(f.tempo.runs.map(r => r.inputSha256)).toEqual(['aa']);
  });
});

describe('zip round trip', () => {
  it('reads back the bundle with its scenario keys and OEP link', async () => {
    const zip = new JSZip();
    zip.file('model.yaml', 'x: 1');
    addBundleToZip(zip, model, jobs);
    const reread = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
    const b = await readBundleFromZip(reread);
    expect(b).toMatchObject({ label: 'Arica study', acronym: 'ARICA', oep: { uid: '11111111-1111-4111-8111-111111111111', version: '3' } });
    expect(b.scenarios.find(s => s.acronym === 'HIGH-RE').key).toBe('high_re');
  });

  it('keeps only runs of scenarios that are in the bundle, and skips empty acronyms', () => {
    const m = { ...model, metadata: { ...model.metadata, bundle: { ...model.metadata.bundle, scenarios: [
      { key: '__base__', acronym: 'ARICA' }, { key: 'high_re', acronym: 'HIGH-RE' }, { key: null, acronym: 'MANUAL' }, { key: 'k', acronym: '' },
    ] } } };
    const js = [
      { result: { provenance: { modelId: 'm1', inputSha256: 'b0' } } },
      { result: { provenance: { modelId: 'm1', scenario: 'high_re', inputSha256: 'h1' } } },
      { result: { provenance: { modelId: 'm1', scenario: 'unknown', inputSha256: 'u1' } } },
    ];
    const f = bundleFile(m, js);
    expect(f.tempo.runs.map(r => r.inputSha256)).toEqual(['b0', 'h1']);
    expect(Object.keys(f.tempo.scenarioKeys)).not.toContain('');
  });

  it('trusts only a real OEP link: rebuilds the url, drops foreign iri and bad versions', async () => {
    const zip = new JSZip();
    const mk = oep => JSON.stringify({ format: 'tempo-scenario-bundle/1', oekg: { label: 'x', acronym: 'X' }, oep });
    zip.file(BUNDLE_FILE, mk({ uid: '11111111-1111-4111-8111-111111111111', url: 'https://evil.example', iri: 'https://evil.example/i', version: 'abc' }));
    const ok = await readBundleFromZip(zip);
    expect(ok.oep).toEqual({ uid: '11111111-1111-4111-8111-111111111111', url: 'https://openenergyplatform.org/scenario-bundles/id/11111111-1111-4111-8111-111111111111', iri: null, version: null });
    zip.file(BUNDLE_FILE, mk({ uid: 'not-a-uuid', url: 'https://evil.example' }));
    expect((await readBundleFromZip(zip)).oep).toBeNull();
  });

  it('returns null when the archive has no bundle', async () => {
    expect(await readBundleFromZip(new JSZip())).toBeNull();
  });

  it('ignores a broken bundle file', async () => {
    const zip = new JSZip();
    zip.file(BUNDLE_FILE, '{not json');
    expect(await readBundleFromZip(zip)).toBeNull();
  });

  it('the extra file does not change archive format detection', () => {
    for (const names of [['model.yaml', 'model_config/locations.yaml'], ['network.nc'], ['tempo_model.json', 'data/REGION.csv']]) {
      expect(detectArchiveFormat([...names, BUNDLE_FILE])).toBe(detectArchiveFormat(names));
    }
  });
});
