/*
 * form-container sample API — a replica of the real API made of sheets, for building and demoing
 * forms before the API is connected. A form uses it when its `API Base` is a path on this site
 * (e.g. /udit/drafts/udit/sample-api) instead of an API address.
 *
 * One sheet per endpoint, at the endpoint's own path under the base, in lower case as Edge
 * Delivery serves it (/v1/profile/schoolPartner → <base>/v1/profile/schoolpartner.json):
 *   GET /v1/profile/me          → <base>/v1/profile/me.json
 *   GET /v1/profile/me/account  → <base>/v1/profile/me/account.json
 * A sheet holds one row per sample user: `ID` (the test persona, e.g. pro-plus-approved), then the
 * response's fields as columns in dot notation (`shippingAddress.city`, `membership.status`).
 * Lists may be written as "A, B". A sheet without an ID column is returned as it is (option lists).
 *
 * Who is asking: the test persona being previewed (Preview as / ?as=). Nobody (signed out) = 401,
 * like the real API. Saving (PUT / POST / PATCH) keeps the sent data for that user and endpoint in
 * this browser session; the next GET of the same endpoint returns the sheet row with it merged in.
 * Nothing is ever sent anywhere.
 */
const text = (v) => String(v ?? '').trim();
const META = ['id', 'label', 'signed in', 'show'];

/** Is this API base a sample API (a path on this site)? */
export const isSampleApi = (base) => /^\/(?!\/)/.test(text(base));

const withJson = (path) => {
  const [p] = text(path).split(/[?#]/);
  return /\.json$/i.test(p) ? p : `${p}.json`;
};
// Edge Delivery serves every path in lower case (…/schoolPartner is at …/schoolpartner.json), while
// API endpoints keep their own spelling (/v1/profile/schoolPartner): fetch the lower-case path
const sheetUrl = (base, endpoint) => `${text(base)}${withJson(endpoint)}`.toLowerCase();
const storeKey = (base, endpoint, user) => `fc-sample-api:${text(base)}${withJson(endpoint)}:${user}`;

function setPath(obj, path, value) {
  const keys = path.split('.');
  let node = obj;
  keys.slice(0, -1).forEach((k) => {
    if (typeof node[k] !== 'object' || node[k] === null) node[k] = {};
    node = node[k];
  });
  node[keys[keys.length - 1]] = value;
}

function merge(target, source) {
  Object.entries(source || {}).forEach(([k, v]) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object') merge(target[k], v);
    else target[k] = v;
  });
  return target;
}

function readStored(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

/** A sheet row → the response object (dot-path columns nest). */
export function rowToObject(row) {
  const out = {};
  Object.entries(row || {}).forEach(([col, value]) => {
    if (META.includes(col.trim().toLowerCase()) || text(value) === '') return;
    let v = value;
    if (/^(true|false)$/i.test(text(v))) v = text(v).toLowerCase() === 'true';
    setPath(out, col.trim(), v);
  });
  return out;
}

/**
 * GET an endpoint from the sample API.
 * @returns {Promise<{ status: number, ok: boolean, json: any }>}
 */
export async function sampleGet(base, endpoint, user, fetchJson) {
  const sheet = await fetchJson(sheetUrl(base, endpoint));
  if (!sheet) return { status: 404, ok: false, json: null };
  const rows = Array.isArray(sheet.data) ? sheet.data : null;
  if (!rows || !rows.length || !('ID' in rows[0])) return { status: 200, ok: true, json: sheet };
  if (!user || user === 'signed-out') return { status: 401, ok: false, json: null };
  const row = rows.find((r) => text(r.ID).toLowerCase() === user);
  if (!row) return { status: 404, ok: false, json: null };
  const json = merge(rowToObject(row), readStored(storeKey(base, endpoint, user)) || {});
  return { status: 200, ok: true, json };
}

/** Save to the sample API: kept for this user and endpoint in this browser session. */
export function sampleSave(base, endpoint, user, payload) {
  if (!user || user === 'signed-out') return { status: 401, ok: false, json: null };
  const key = storeKey(base, endpoint, user);
  const saved = merge(readStored(key) || {}, payload && typeof payload === 'object' ? payload : {});
  try {
    sessionStorage.setItem(key, JSON.stringify(saved));
  } catch { /* storage blocked: the save just isn't kept */ }
  return { status: 200, ok: true, json: saved };
}
