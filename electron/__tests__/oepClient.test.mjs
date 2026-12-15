import { describe, it, expect } from 'vitest';
import client from '../oep/client.cjs';
const { createOepClient, publishBundle, pullBundle, versionOf } = client;

const API = 'https://openenergyplatform.org/api/v0/scenario-bundles';
const reply = (status, body, etag) => ({
  ok: status < 400, status,
  headers: new Headers(etag ? { ETag: etag } : {}),
  json: async () => body,
});
const mockFetch = (calls, ...replies) => async (url, init) => { calls.push({ url, ...init }); return replies.shift(); };

describe('versionOf', () => {
  it('reads weak, quoted and bare ETags', () => {
    expect(versionOf('W/"4"')).toBe('4');
    expect(versionOf('"1"')).toBe('1');
    expect(versionOf(null)).toBeNull();
  });
});

describe('publishBundle', () => {
  it('creates a new bundle with the token and no If-Match', async () => {
    const calls = [];
    const c = createOepClient({ fetch: mockFetch(calls, reply(201, { _meta: { uid: '11111111-1111-4111-8111-111111111111', iri: 'i1', version: 1 } }, '"1"')) });
    const res = await publishBundle(c, 'tok', { payload: { label: 'x' }, oep: null });
    expect(calls[0]).toMatchObject({ url: `${API}/`, method: 'POST' });
    expect(calls[0].headers.Authorization).toBe('Token tok');
    expect(calls[0].headers['If-Match']).toBeUndefined();
    expect(res).toMatchObject({ ok: true, oep: { uid: '11111111-1111-4111-8111-111111111111', iri: 'i1', version: '1', url: 'https://openenergyplatform.org/scenario-bundles/id/11111111-1111-4111-8111-111111111111' } });
  });

  it('replaces a published bundle guarded by its version', async () => {
    const calls = [];
    const c = createOepClient({ fetch: mockFetch(calls, reply(200, { _meta: { uid: '11111111-1111-4111-8111-111111111111', version: 4 } }, '"4"')) });
    const res = await publishBundle(c, 'tok', { payload: {}, oep: { uid: '11111111-1111-4111-8111-111111111111', version: '3' } });
    expect(calls[0]).toMatchObject({ url: `${API}/11111111-1111-4111-8111-111111111111/replace/`, method: 'POST' });
    expect(calls[0].headers['If-Match']).toBe('"3"');
    expect(res.oep.version).toBe('4');
  });

  it('explains a stale version and SHACL violations', async () => {
    const c = createOepClient({ fetch: mockFetch([], reply(412, { detail: 'x' }), reply(400, { detail: 'Shape', violations: [{ message: 'Study target: This should cover at least one technology.' }] })) });
    const stale = await publishBundle(c, 'tok', { payload: {}, oep: { uid: '11111111-1111-4111-8111-111111111111', version: '1' } });
    expect(stale).toMatchObject({ ok: false, status: 412 });
    expect(stale.message).toMatch(/Pull/);
    const bad = await publishBundle(c, 'tok', { payload: {}, oep: null });
    expect(bad.violations).toEqual(['Study target: This should cover at least one technology.']);
  });

  it('refuses without a token and makes no request', async () => {
    const calls = [];
    const res = await publishBundle(createOepClient({ fetch: mockFetch(calls) }), null, { payload: {}, oep: null });
    expect(res).toMatchObject({ ok: false, status: 401 });
    expect(calls).toHaveLength(0);
  });
});

describe('pullBundle', () => {
  it('finds a bundle by acronym, then reads it with its version', async () => {
    const calls = [];
    const c = createOepClient({ fetch: mockFetch(calls,
      reply(200, { results: [{ acronym: 'ARICA 1', _meta: { uid: '99999999-9999-4999-8999-999999999999' } }] }),
      reply(200, { label: 'x', _meta: { uid: '99999999-9999-4999-8999-999999999999', iri: 'i9', version: 2 } }, '"2"')) });
    const res = await pullBundle(c, { acronym: 'ARICA 1' });
    expect(calls[0].url).toBe(`${API}/?acronym=ARICA%201`);
    expect(calls[1].url).toBe(`${API}/99999999-9999-4999-8999-999999999999/`);
    expect(res).toMatchObject({ ok: true, body: { label: 'x' }, oep: { uid: '99999999-9999-4999-8999-999999999999', version: '2' } });
  });

  it('reports a missing acronym as not found', async () => {
    const c = createOepClient({ fetch: mockFetch([], reply(200, { results: [] })) });
    expect(await pullBundle(c, { acronym: 'NONE' })).toMatchObject({ ok: false, status: 404 });
  });
});

describe('untrusted ids', () => {
  const bad = '../../../tables/x/rows/new?';
  it('refuses a malformed uid on publish and pull without a request', async () => {
    const calls = [];
    const c = createOepClient({ fetch: mockFetch(calls) });
    expect(await publishBundle(c, 'tok', { payload: {}, oep: { uid: bad, version: '1' } })).toMatchObject({ ok: false, status: 400, message: 'Invalid OEP bundle id.' });
    expect(await pullBundle(c, { uid: bad })).toMatchObject({ ok: false, status: 400 });
    expect(calls).toHaveLength(0);
  });
  it('refuses a malformed uid from a search hit', async () => {
    const calls = [];
    const c = createOepClient({ fetch: mockFetch(calls, reply(200, { results: [{ acronym: 'A', _meta: { uid: bad } }] })) });
    expect(await pullBundle(c, { acronym: 'A' })).toMatchObject({ ok: false, status: 400 });
    expect(calls).toHaveLength(1);
  });
  it('sends no If-Match for a malformed version', async () => {
    const calls = [];
    const c = createOepClient({ fetch: mockFetch(calls, reply(428, {})) });
    await publishBundle(c, 'tok', { payload: {}, oep: { uid: '11111111-1111-4111-8111-111111111111', version: '1"x' } });
    expect(calls[0].headers['If-Match']).toBeUndefined();
  });
  it('asks for an acronym when given nothing', async () => {
    const c = createOepClient({ fetch: mockFetch([]) });
    expect(await pullBundle(c, {})).toMatchObject({ ok: false, status: 400, message: 'Give the bundle acronym to pull.' });
  });
});

describe('pullBundle by acronym', () => {
  it('takes the exact acronym, not the first hit, and 404s without one', async () => {
    const calls = [];
    const hit = (acronym, uid) => ({ acronym, _meta: { uid } });
    const A = '22222222-2222-4222-8222-222222222222', B = '33333333-3333-4333-8333-333333333333';
    const c = createOepClient({ fetch: mockFetch(calls,
      reply(200, { results: [hit('ARICA-2', A), hit('ARICA', B)] }),
      reply(200, { _meta: { uid: B, version: 1 } }, '"1"'),
      reply(200, { results: [hit('ARICA-2', A)] })) });
    const res = await pullBundle(c, { acronym: 'ARICA' });
    expect(calls[1].url).toBe(`${API}/${B}/`);
    expect(res.ok).toBe(true);
    const none = await pullBundle(c, { acronym: 'ARICA' });
    expect(none).toMatchObject({ ok: false, status: 404 });
  });

  it('gives every request a timeout signal', async () => {
    const calls = [];
    const c = createOepClient({ fetch: mockFetch(calls, reply(200, { results: [] })) });
    await c.findByAcronym('X');
    expect(calls[0].signal).toBeInstanceOf(AbortSignal);
  });
});
