import { describe, it, expect } from 'vitest';
import { canonicalJson, sha256Hex, buildProvenance, withProvenance, solveInput } from '../runProvenance';

describe('canonicalJson', () => {
  it('sorts keys at every depth and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { z: 1, y: 2 }], c: undefined } }))
      .toBe('{"a":{"d":[1,{"y":2,"z":1}]},"b":1}');
  });
});

describe('sha256Hex', () => {
  it('matches the FIPS 180-2 test vector', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('buildProvenance', () => {
  const modelData = {
    name: 'Arica', solver: 'highs', scenario: 'high_re',
    modelConfig: { startDate: '2030-01-01', endDate: '2030-01-07', calliopeVersion: '0.7.0', solverOptions: { threads: 4 } },
    locations: [{ name: 'a', lat: 1 }],
  };

  it('records what is needed to repeat the run', async () => {
    const p = await buildProvenance({ modelData, modelId: 'm1', framework: 'calliope', scenario: 'high_re', source: 'run' });
    expect(p).toMatchObject({
      schema: 'tempo-run-provenance/1', modelId: 'm1', modelName: 'Arica', framework: 'calliope',
      calliopeVersion: '0.7.0', solver: 'highs', solverOptions: { threads: 4 }, scenario: 'high_re', override: null,
      timeWindow: { startDate: '2030-01-01', endDate: '2030-01-07' }, source: 'run',
    });
    expect(p.inputSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(p.inputBytes).toBeGreaterThan(0);
  });

  it('records no Calliope version for other engines', async () => {
    const p = await buildProvenance({ modelData: { ...modelData, modelConfig: { ...modelData.modelConfig, calliopeVersion: '0.6.8' } }, framework: 'pypsa' });
    expect(p.calliopeVersion).toBeNull();
  });

  it('the hash ignores key order but not values', async () => {
    const reordered = { locations: modelData.locations, modelConfig: modelData.modelConfig, scenario: 'high_re', solver: 'highs', name: 'Arica' };
    const a = await buildProvenance({ modelData, framework: 'calliope' });
    const b = await buildProvenance({ modelData: reordered, framework: 'calliope' });
    const c = await buildProvenance({ modelData: { ...modelData, solver: 'cbc' }, framework: 'calliope' });
    expect(b.inputSha256).toBe(a.inputSha256);
    expect(c.inputSha256).not.toBe(a.inputSha256);
  });
});

describe('solveInput hash', () => {
  const base = {
    id: 'm1', createdAt: 'a', updatedAt: 'b', name: 'X', solver: 'highs',
    metadata: { bundle: { name: 'b1' }, description: 'd', author: 'me' },
    modelConfig: { startDate: '2030-01-01' },
  };
  const hash = async m => (await buildProvenance({ modelData: m, framework: 'calliope' })).inputSha256;

  it('ignores id, timestamps and study metadata', async () => {
    const other = { ...base, id: 'm2', updatedAt: 'c', metadata: { author: 'me', bundle: { name: 'zz' }, description: 'other' } };
    expect(await hash(other)).toBe(await hash(base));
    expect(solveInput(base).metadata).toEqual({ author: 'me' });
  });

  it('changes with a parameter', async () => {
    expect(await hash({ ...base, solver: 'cbc' })).not.toBe(await hash(base));
    expect(await hash({ ...base, metadata: { ...base.metadata, author: 'you' } })).not.toBe(await hash(base));
  });

  it('hashes a series with csvContent and data like csvContent alone', async () => {
    const withData = { ...base, timeSeries: [{ name: 't', csvContent: 'a,1', data: [[1]], columns: ['a'], statistics: {} }] };
    const csvOnly = { ...base, timeSeries: [{ name: 't', csvContent: 'a,1' }] };
    expect(await hash(withData)).toBe(await hash(csvOnly));
    const dataOnly = { ...base, timeSeries: [{ name: 't', data: [[1]] }] };
    expect(solveInput(dataOnly).timeSeries[0].data).toEqual([[1]]);
  });
});

describe('withProvenance', () => {
  it('adds the stamp to a result, or leaves the result alone without one', () => {
    expect(withProvenance({ objective: 1 }, { inputSha256: 'x' })).toEqual({ objective: 1, provenance: { inputSha256: 'x' } });
    expect(withProvenance({ objective: 1 }, null)).toEqual({ objective: 1 });
  });
});
