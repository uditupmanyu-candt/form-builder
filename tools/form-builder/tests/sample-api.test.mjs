/* Unit tests for blocks/form-container/sample-api.js (sheets standing in for the real API). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isSampleApi, rowToObject, sampleGet, sampleSave,
} from '../../../blocks/form-container/sample-api.js';

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k),
};
const sheets = {
  '/sample/v1/profile/me/account.json': {
    data: [
      { ID: 'pro', uaid: '2001', firstName: 'Alex', 'shippingAddress.city': 'Austin', 'shippingAddress.zip': '78701', isPublic: 'true' },
      { ID: 'teen', uaid: '2002', firstName: 'Maya', 'shippingAddress.city': '' },
    ],
  },
  '/sample/v1/profile/coach-types.json': { data: [{ Label: 'College Coach', Value: 'COLLEGE_COACH' }] },
};
const fetchJson = async (url) => sheets[url] || null;

test('which API bases are sample APIs', () => {
  assert.ok(isSampleApi('/udit/drafts/udit/sample-api'));
  assert.ok(!isSampleApi('https://services.ustacoaching.com'));
  assert.ok(!isSampleApi('//evil.example'));
  assert.ok(!isSampleApi(''));
});

test('a row becomes the response object', () => {
  assert.deepEqual(rowToObject({ ID: 'x', Label: 'X', 'a.b': '1', c: 'true', d: '' }), { a: { b: '1' }, c: true });
});

test('GET: the user\'s row, 401 when signed out, 404 for unknown users, option sheets as they are', async () => {
  const r = await sampleGet('/sample', '/v1/profile/me/account', 'pro', fetchJson);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, {
    uaid: '2001', firstName: 'Alex', shippingAddress: { city: 'Austin', zip: '78701' }, isPublic: true,
  });
  assert.equal((await sampleGet('/sample', '/v1/profile/me/account', '', fetchJson)).status, 401);
  assert.equal((await sampleGet('/sample', '/v1/profile/me/account', 'signed-out', fetchJson)).status, 401);
  assert.equal((await sampleGet('/sample', '/v1/profile/me/account', 'nobody', fetchJson)).status, 404);
  assert.equal((await sampleGet('/sample', '/v1/missing', 'pro', fetchJson)).status, 404);
  const options = await sampleGet('/sample', '/v1/profile/coach-types', 'pro', fetchJson);
  assert.equal(options.json.data[0].Value, 'COLLEGE_COACH');
});

test('PUT keeps the save for that user; the next GET returns it merged', async () => {
  sampleSave('/sample', '/v1/profile/me/account', 'pro', { shippingAddress: { city: 'Dallas' }, mobilePhone: '5125550100' });
  const r = await sampleGet('/sample', '/v1/profile/me/account', 'pro', fetchJson);
  assert.equal(r.json.shippingAddress.city, 'Dallas');
  assert.equal(r.json.shippingAddress.zip, '78701', 'unchanged fields stay');
  assert.equal(r.json.mobilePhone, '5125550100');
  const teen = await sampleGet('/sample', '/v1/profile/me/account', 'teen', fetchJson);
  assert.equal(teen.json.firstName, 'Maya', 'other users are not affected');
  assert.equal(sampleSave('/sample', '/v1/profile/me/account', '', {}).status, 401);
});
