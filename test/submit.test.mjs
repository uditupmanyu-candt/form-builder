/*
 * Unit tests for blocks/form-container/submit.js (how a save is sent) and the file-type check of
 * form-file. Run: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  origin: 'http://localhost',
  location: {
    hostname: 'localhost', href: 'http://localhost/?src=mail', search: '?src=mail', origin: 'http://localhost', hash: '',
  },
  hlx: {},
  addEventListener() {},
};
globalThis.document = globalThis.document || {
  querySelector: () => null,
  querySelectorAll: () => [],
  head: { append() {} },
  addEventListener() {},
};

const {
  buildRequest, parseHeaders, refusedHeader, flatten, hasFiles, describeFiles,
} = await import('../blocks/form-container/submit.js');
const { accepts } = await import('../blocks/form-container/components/form-file.js');

test('JSON POST with the token, exactly as before', () => {
  const r = buildRequest({
    url: '/api/x', method: 'POST', payload: { a: 1 }, token: 'T',
  });
  assert.equal(r.url, '/api/x');
  assert.deepEqual(r.init, {
    method: 'POST', headers: { Authorization: 'Bearer T', 'Content-Type': 'application/json' }, body: '{"a":1}',
  });
});

test('no token = no Authorization header (not an empty "Bearer ")', () => {
  const r = buildRequest({ url: '/api/x', payload: {} });
  assert.equal(r.init.headers.Authorization, undefined);
});

test('GET: the answers as a query, no body, no Content-Type', () => {
  const r = buildRequest({
    url: '/api/search?v=2',
    method: 'get',
    payload: {
      q: 'tennis', filter: { kind: 'school' }, levels: ['1', '3'], empty: null,
    },
  });
  assert.equal(r.url, '/api/search?v=2&q=tennis&filter.kind=school&levels=1&levels=3');
  assert.equal(r.init.body, undefined);
  assert.equal(r.init.headers['Content-Type'], undefined);
});

test('form-urlencoded and multipart', () => {
  const f = buildRequest({ url: '/u', payload: { a: { b: 'x y' }, ok: true }, format: 'form' });
  assert.equal(f.init.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal(f.init.body, 'a.b=x+y&ok=true');
  const m = buildRequest({ url: '/u', payload: { a: 'b' }, format: 'multipart' });
  assert.ok(m.init.body instanceof FormData);
  assert.equal(m.init.headers['Content-Type'], undefined); // the browser adds the boundary
});

test('files force multipart; they are described for showing', () => {
  const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });
  const payload = { name: 'Ann', docs: [file] };
  assert.equal(hasFiles(payload), true);
  const r = buildRequest({ url: '/u', payload, format: 'json' });
  assert.equal(r.format, 'multipart');
  assert.equal(r.init.body.get('docs').name, 'notes.txt');
  assert.deepEqual(describeFiles(payload), { name: 'Ann', docs: [{ file: 'notes.txt', size: 5, type: 'text/plain' }] });
});

test('flatten: dots nest, lists repeat, empty values are left out', () => {
  assert.deepEqual(flatten({ a: { b: 1, c: null }, l: ['x', 'y'], t: false }), [['a.b', '1'], ['l', 'x'], ['l', 'y'], ['t', 'false']]);
});

test('Request Headers: allowed ones (values like urlParam:), secrets refused', () => {
  const { headers, refused } = parseHeaders('X-Form: contact\nX-Src = urlParam:src\nAuthorization: Bearer x\nX-Api-Key: k\nX-Session-Id: s\nContent-Type: text/plain\nbad header: x', {});
  assert.deepEqual(headers, { 'X-Form': 'contact', 'X-Src': 'mail' });
  assert.deepEqual(refused, ['Authorization', 'X-Api-Key', 'X-Session-Id', 'Content-Type', 'bad header']);
  ['Cookie', 'X-Auth-Token', 'x-client-secret', 'Password'].forEach((n) => assert.equal(refusedHeader(n), true, n));
  ['X-Request-Source', 'Accept-Language', 'X-Form-Version'].forEach((n) => assert.equal(refusedHeader(n), false, n));
});

test('a custom header cannot replace the token or the Content-Type', () => {
  const { headers } = parseHeaders('Authorization: Bearer stolen\nContent-Type: text/plain');
  const r = buildRequest({
    url: '/u', payload: {}, headers, token: 'REAL',
  });
  assert.equal(r.init.headers.Authorization, 'Bearer REAL');
  assert.equal(r.init.headers['Content-Type'], 'application/json');
});

test('file types: extensions, wildcards, MIME types, blank = any', () => {
  const pdf = { name: 'cv.PDF', type: 'application/pdf' };
  const png = { name: 'me.png', type: 'image/png' };
  assert.equal(accepts(pdf, '.pdf'), true);
  assert.equal(accepts(png, '.pdf, image/*'), true);
  assert.equal(accepts(png, 'application/pdf'), false);
  assert.equal(accepts(png, ''), true);
});
