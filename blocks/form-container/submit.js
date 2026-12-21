/*
 * form-container requests — how a form's save (and a button's own action) is sent.
 *
 * Form row columns:
 *   Submit HTTP method  POST (blank) | PUT | PATCH | GET. GET sends the answers as query
 *                       parameters and no body (dots for nesting: shippingAddress.city=…).
 *                       A button's Action Method may also be DELETE (sent with a body, as before).
 *   Body Format         json (blank: a JSON body, as before) | form (application/x-www-form-
 *                       urlencoded) | multipart (multipart/form-data). Files (form-file) are only
 *                       sent as multipart: a form with files uses it whatever this says.
 *   Request Headers     extra headers, one `Name: value` (or `Name = value`) per line; the value
 *                       may use `urlParam:x`, `store:field` … like Additional Payload Mapping.
 *                       Non-secret headers only: Authorization, Cookie, Content-Type, Host … and
 *                       any name with token, secret, password, key, auth, session or credential
 *                       in it are refused (client code is public: secrets belong on the server).
 * The sign-in token, when there is one, goes as `Authorization: Bearer …` (never from a sheet).
 */
import { resolveSource, text } from './form-utils.js';

export const BODY_FORMATS = ['json', 'form', 'multipart'];
const FORBIDDEN = new Set(['authorization', 'proxy-authorization', 'cookie', 'cookie2', 'set-cookie',
  'host', 'content-type', 'content-length', 'connection', 'origin', 'referer', 'transfer-encoding']);
const SECRET = /token|secret|passw|key|auth|session|credential/i;
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

/** Is this header name refused (secret-looking or one the browser / the block sets)? */
export const refusedHeader = (name) => FORBIDDEN.has(name.toLowerCase()) || SECRET.test(name)
  || !HEADER_NAME.test(name);

/** A Request Headers cell → { headers: { name: value }, refused: [names] }. */
export function parseHeaders(cell, values = {}) {
  const headers = {};
  const refused = [];
  String(cell ?? '').split('\n').map((l) => l.trim()).filter(Boolean)
    .forEach((line) => {
      const at = line.search(/[:=]/);
      if (at < 1) return;
      const name = line.slice(0, at).trim();
      const raw = line.slice(at + 1).trim();
      if (refusedHeader(name)) {
        refused.push(name);
        return;
      }
      const v = resolveSource(raw, values);
      if (v !== undefined && v !== null && v !== '') headers[name] = String(v);
    });
  return { headers, refused };
}

const isFile = (v) => typeof File !== 'undefined' && v instanceof File;

/** Does the payload hold a File anywhere? */
export function hasFiles(value) {
  if (isFile(value)) return true;
  if (Array.isArray(value)) return value.some(hasFiles);
  if (value && typeof value === 'object') return Object.values(value).some(hasFiles);
  return false;
}

/**
 * A payload → [[key, value]] for a query, a form body or multipart: dots nest
 * (`address.city`), a list repeats its key, empty values (null / undefined) are left out,
 * true / false become "true" / "false". Files stay File objects (multipart only).
 */
export function flatten(value, prefix = '', out = []) {
  if (value === null || value === undefined) return out;
  if (isFile(value)) {
    out.push([prefix, value]);
  } else if (Array.isArray(value)) {
    value.forEach((v) => {
      if (v !== null && typeof v === 'object' && !isFile(v)) flatten(v, prefix, out);
      else if (v !== null && v !== undefined) out.push([prefix, isFile(v) ? v : String(v)]);
    });
  } else if (typeof value === 'object') {
    Object.entries(value).forEach(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k, out));
  } else if (prefix) {
    out.push([prefix, String(value)]);
  }
  return out;
}

/** Files described for showing (the sample API's "What was sent"): { name, size, type }. */
export function describeFiles(value) {
  if (isFile(value)) return { file: value.name, size: value.size, type: value.type };
  if (Array.isArray(value)) return value.map(describeFiles);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, describeFiles(v)]));
  }
  return value;
}

/**
 * The fetch() arguments for a save.
 * @param {object} o
 * @param {string} o.url       the endpoint (API Base + path)
 * @param {string} o.method    POST | PUT | PATCH | DELETE | GET
 * @param {*}      o.payload   what to send
 * @param {string} o.format    json | form | multipart (blank = json)
 * @param {object} o.headers   extra headers (parseHeaders().headers)
 * @param {string} o.token     the sign-in token ('' = none)
 * @returns {{ url: string, init: RequestInit, format: string }}
 */
export function buildRequest({
  url, method = 'POST', payload, format = '', headers = {}, token = '',
}) {
  const m = text(method).toUpperCase() || 'POST';
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (m === 'GET') {
    const query = new URLSearchParams(flatten(payload).filter(([, v]) => !isFile(v))).toString();
    const sep = url.includes('?') ? '&' : '?';
    return { url: query ? `${url}${sep}${query}` : url, init: { method: 'GET', headers: h }, format: 'query' };
  }
  let f = BODY_FORMATS.includes(text(format).toLowerCase()) ? text(format).toLowerCase() : 'json';
  if (hasFiles(payload)) f = 'multipart';
  if (f === 'multipart') {
    const body = new FormData();
    flatten(payload).forEach(([k, v]) => {
      if (isFile(v)) body.append(k, v, v.name);
      else body.append(k, v);
    });
    // no Content-Type: the browser sets it, with the multipart boundary
    return { url, init: { method: m, headers: h, body }, format: f };
  }
  if (f === 'form') {
    return {
      url,
      init: {
        method: m,
        headers: { ...h, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(flatten(payload)).toString(),
      },
      format: f,
    };
  }
  return {
    url,
    init: { method: m, headers: { ...h, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) },
    format: 'json',
  };
}

/** The form row's request settings, resolved now. */
export function requestSettings(row, values) {
  const { headers, refused } = parseHeaders(row['Request Headers'], values);
  return { headers, refused, format: text(row['Body Format']).toLowerCase() };
}
