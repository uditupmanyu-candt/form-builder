/*
 * Unit tests for blocks/form-container/submit-service.js ("Also send to": the request to the
 * submit service and what its answers mean). Run: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = globalThis.window || {
  origin: 'http://localhost',
  location: {
    hostname: 'localhost', href: 'http://localhost/', search: '', origin: 'http://localhost', hash: '',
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
  usesService, serviceAddress, serviceFor, formPathOf, fileBytes, serviceRequest, serviceOutcome,
  SERVICE_MAX_BYTES,
} = await import('../blocks/form-container/submit-service.js');

test('a form uses the service only with Email To, Sheet or Webhook', () => {
  assert.equal(usesService({}), false);
  assert.equal(usesService({ 'Email Subject': 'x', 'Attach PDF': 'true' }), false);
  ['Email To', 'Sheet', 'Webhook'].forEach((c) => assert.equal(usesService({ [c]: 'x' }), true, c));
});

test('the service address: the form row, else the site setting; https only', () => {
  const row = { 'Email To': 'a@example.com' };
  assert.deepEqual(serviceFor({}, { 'submit-service': 'https://s.example' }), { url: '', problem: '' });
  assert.deepEqual(serviceFor(row, {}), { url: '', problem: 'no-service' });
  assert.equal(serviceFor(row, { 'submit-service': 'https://s.example/api/v1/web/x/submit' }).url, 'https://s.example/api/v1/web/x/submit');
  assert.equal(serviceFor({ ...row, 'Submit Service': 'https://own.example/' }, { 'submit-service': 'https://s.example' }).url, 'https://own.example/');
  assert.deepEqual(serviceFor({ ...row, 'Submit Service': 'http://s.example' }), { url: '', problem: 'bad-service' });
  assert.equal(serviceAddress('http://localhost:4000/x'), 'http://localhost:4000/x');
  assert.equal(serviceAddress(['javascript', 'alert(1)'].join(':')), '');
  assert.equal(serviceAddress('/relative'), '');
});

test('the form path from the block link', () => {
  assert.equal(formPathOf('https://main--s--o.aem.page/forms/contact.json'), '/forms/contact');
  assert.equal(formPathOf('https://main--s--o.aem.page/forms/contact.json?x=1'), '/forms/contact');
  assert.equal(formPathOf('not a url'), '');
});

test('JSON without files: the answers and the robot check token, nothing else', () => {
  const r = serviceRequest('https://s.example', {
    form: '/forms/contact', formId: 'contact', page: 'https://site/contact', data: { name: 'Ada', a: { b: 1 } }, captchaToken: 'T',
  });
  assert.equal(r.init.method, 'POST');
  assert.deepEqual(r.init.headers, { 'Content-Type': 'application/json' });
  assert.deepEqual(JSON.parse(r.init.body), {
    form: '/forms/contact', formId: 'contact', page: 'https://site/contact', data: { name: 'Ada', a: { b: 1 } }, captchaToken: 'T',
  });
});

test('files: multipart with a submission part and one part per file', async () => {
  const cv = new File(['%PDF-1.4'], 'cv.pdf', { type: 'application/pdf' });
  const two = [new File(['a'], 'a.png', { type: 'image/png' }), new File(['bb'], 'b.png', { type: 'image/png' })];
  const data = { name: 'Ada', cv, docs: { pics: two } };
  assert.equal(fileBytes(data), cv.size + 3);
  const r = serviceRequest('https://s.example', {
    form: '/f', formId: 'f', page: 'p', data,
  });
  assert.equal(r.init.headers, undefined, 'the browser sets the multipart Content-Type');
  const fd = r.init.body;
  const sub = JSON.parse(fd.get('submission'));
  assert.deepEqual(sub.data.cv, { file: 'cv.pdf', size: cv.size, type: 'application/pdf' });
  assert.equal(fd.get('cv').name, 'cv.pdf');
  assert.deepEqual(fd.getAll('docs.pics').map((f) => f.name), ['a.png', 'b.png']);
  assert.equal(SERVICE_MAX_BYTES, 1048576);
});

test('the service answers → what the visitor sees', () => {
  assert.deepEqual(serviceOutcome({ status: 200, json: { ok: true, id: 'x' } }), { ok: true, key: '' });
  assert.deepEqual(serviceOutcome({ status: 502, json: { ok: false, id: 'r1' } }), { ok: true, key: 'service-partial', vars: { id: 'r1' } });
  assert.equal(serviceOutcome({ status: 502, json: null }).key, 'save-failed');
  assert.equal(serviceOutcome({ status: 413, json: {} }).key, 'service-too-large');
  assert.deepEqual(serviceOutcome({ status: 400, json: { errors: { email: 'x', name: 'y' } } }).fields, ['email', 'name']);
  assert.equal(serviceOutcome({ status: 400, json: { reason: 'timeout-or-duplicate' } }).key, 'captcha-required');
  assert.equal(serviceOutcome({ status: 400, json: { reason: 'no secret for turnstile' } }).key, 'save-failed');
  assert.equal(serviceOutcome({ status: 0, json: null }).key, 'save-failed');
  assert.equal(serviceOutcome({ status: 200, json: null }).key, 'save-failed', '200 without ok is not trusted');
});
