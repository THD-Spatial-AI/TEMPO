// electron/oep/client.cjs
// -------------------------------------------------------------------------
// Open Energy Platform scenario-bundle REST client (api/v0/scenario-bundles).
// No electron dependency, so it is unit-tested with an injected fetch.
// Writes need "Authorization: Token <token>"; every write after a create is
// guarded by If-Match with the bundle version (its ETag).

const OEP_ORIGIN = 'https://openenergyplatform.org';
const API = `${OEP_ORIGIN}/api/v0/scenario-bundles`;

const UID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const badId = () => ({ ok: false, status: 400, message: 'Invalid OEP bundle id.' });

const versionOf = (etag) => (etag ? String(etag).replace(/^W\//, '').replace(/"/g, '') : null);
const bundlePageUrl = (uid) => `${OEP_ORIGIN}/scenario-bundles/id/${uid}`;

function violationsOf(body) {
  if (!body || typeof body !== 'object') return [];
  if (Array.isArray(body.violations)) {
    return body.violations.map(v => (typeof v === 'string' ? v : v.message || JSON.stringify(v)));
  }
  return Object.entries(body)
    .filter(([k]) => k !== 'detail' && k !== 'pre_existing_violations')
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(' ') : typeof v === 'string' ? v : JSON.stringify(v)}`);
}

function describeError(status, body, headers) {
  const detail = body && typeof body === 'object' && typeof body.detail === 'string' ? body.detail : null;
  switch (status) {
    case 400: return { message: detail || 'The OEP refused the bundle.', violations: violationsOf(body) };
    case 401: return { message: 'The OEP token is missing or not recognised. Set it in Settings → Open Energy Platform.' };
    case 403: return { message: 'Only an owner of this bundle on the OEP can change it.' };
    case 404: return { message: 'This bundle does not exist on the OEP.' };
    case 409: return { message: detail || 'That acronym is already used by another bundle on the OEP.' };
    case 412:
    case 428: return { message: 'The bundle changed on the OEP since you last published or pulled it. Pull it first.' };
    case 429: return { message: `The OEP is limiting requests; try again in ${headers?.get?.('Retry-After') || 'a few'} seconds.` };
    case 503: return { message: 'The OEP knowledge graph is unavailable right now.' };
    default: return { message: detail || `OEP request failed (HTTP ${status}).` };
  }
}

function createOepClient({ fetch = globalThis.fetch } = {}) {
  async function request(method, url, { token, body, version } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Token ${token}`;
    if (version && /^\d+$/.test(String(version))) headers['If-Match'] = `"${version}"`;
    const res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const data = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, status: res.status, ...describeError(res.status, data, res.headers) };
    return { ok: true, status: res.status, version: versionOf(res.headers.get('ETag')), body: data };
  }
  return {
    findByAcronym: (acronym) => request('GET', `${API}/?acronym=${encodeURIComponent(acronym)}`),
    getBundle: (uid) => request('GET', `${API}/${encodeURIComponent(uid)}/`),
    createBundle: (token, payload) => request('POST', `${API}/`, { token, body: payload }),
    replaceBundle: (token, uid, version, payload) => request('POST', `${API}/${encodeURIComponent(uid)}/replace/`, { token, body: payload, version }),
  };
}

const oepLink = (uid, body, version, fallback = {}) => ({
  uid,
  iri: body?._meta?.iri ?? fallback.iri ?? null,
  version: version ?? (body?._meta?.version != null ? String(body._meta.version) : fallback.version ?? null),
  url: bundlePageUrl(uid),
});

/** Create the bundle, or replace it when `oep` says it is already published. */
async function publishBundle(client, token, { payload, oep }) {
  if (!token) return { ok: false, status: 401, ...describeError(401) };
  if (oep?.uid && !UID_RE.test(String(oep.uid))) return badId();
  const res = oep?.uid
    ? await client.replaceBundle(token, oep.uid, oep.version, payload)
    : await client.createBundle(token, payload);
  if (!res.ok) return res;
  const uid = res.body?._meta?.uid || oep?.uid;
  return { ok: true, body: res.body, oep: { ...oepLink(uid, res.body, res.version, oep || {}), publishedAt: new Date().toISOString() } };
}

/** Read a bundle by uid, or find it by acronym first. */
async function pullBundle(client, { uid, acronym }) {
  let id = uid;
  if (!id && !acronym) return { ok: false, status: 400, message: 'Give the bundle acronym to pull.' };
  if (!id) {
    const list = await client.findByAcronym(acronym);
    if (!list.ok) return list;
    const hit = (list.body?.results || []).find(r => r.acronym === acronym);
    if (!hit) return { ok: false, status: 404, message: `No bundle with the acronym ${acronym} on the OEP.` };
    id = hit._meta?.uid ?? hit.uid;
  }
  if (!UID_RE.test(String(id))) return badId();
  const res = await client.getBundle(id);
  if (!res.ok) return res;
  return { ok: true, body: res.body, oep: oepLink(id, res.body, res.version) };
}

module.exports = { createOepClient, publishBundle, pullBundle, versionOf, bundlePageUrl };
