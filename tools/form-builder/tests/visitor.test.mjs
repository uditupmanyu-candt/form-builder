/*
 * Unit tests for scripts/visitor/visitor.js — the form-container copy of the visitor logic.
 * scripts/user-context.js (used by the `form` block, header, cards…) is NOT changed; these tests
 * keep the copy in step with it: same personas, same segment values, for every persona.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  VISITOR_FIELDS, toLegacy, visitorFromProfile,
} from '../../../scripts/visitor/visitor.js';
import { PERSONA_NAMES, contextFromProfile } from '../../../scripts/user-context.js';

const here = new URL('.', import.meta.url);
const { personas } = JSON.parse(readFileSync(new URL('../../../scripts/visitor/personas.json', here), 'utf8'));
// labels as they were in user-context.js when the copy was made (it doesn't export them)
const baseline = JSON.parse(readFileSync(new URL('user-context-baseline.json', here), 'utf8'));

test('personas.json has the same personas as user-context.js', () => {
  assert.deepEqual(Object.keys(personas).sort(), [...PERSONA_NAMES].sort());
  Object.entries(baseline).forEach(([id, b]) => assert.equal(personas[id].label, b.label, id));
});

test('visitor values equal user-context values for every persona (and signed out)', () => {
  [null, ...Object.values(personas).map((p) => p.profile)].forEach((profile, i) => {
    assert.deepEqual(toLegacy(visitorFromProfile(profile)), contextFromProfile(profile), `case ${i}`);
  });
});

test('visitor values use the new names', () => {
  const v = visitorFromProfile(personas.rally.profile);
  assert.equal(v.isMember, true);
  assert.equal(v.package, 'RALLY');
  assert.equal(v.under18, false);
  assert.equal(visitorFromProfile(personas['under-18'].profile).under18, true);
  assert.equal(visitorFromProfile(null).state, 'signedout');
});

test('the raw profile never leaks into visitor values', () => {
  const v = visitorFromProfile(personas.pro.profile);
  assert.equal('dateOfBirth' in v, false);
  assert.equal('membership' in v, false);
  const known = new Set(VISITOR_FIELDS.map((f) => f.name));
  Object.keys(v).forEach((k) => assert.ok(known.has(k), `${k} is in the registry`));
});

test('personas from the site settings sheet: add, change, hide', async () => {
  const { personasFromSheet } = await import('../../../scripts/visitor/visitor.js');
  const sheet = {
    personas: {
      data: [
        {
          ID: 'pro-plus-pending', Label: 'Pro Plus, Safe Play pending', 'Signed In': 'true', Membership: 'ACTIVE', Package: 'PRO_PLUS', 'Safe Play': 'NOTSTARTED', Age: '40',
        },
        { ID: 'guest', Label: 'Guest', 'Signed In': 'false' },
        { ID: 'lapsed', Show: 'false' },
        { ID: 'Bad ID!', Label: 'ignored' },
      ],
    },
  };
  const p = personasFromSheet(sheet);
  assert.deepEqual(Object.keys(p).sort(), ['guest', 'lapsed', 'pro-plus-pending']);
  assert.equal(p.lapsed, null, 'Show = false hides a built-in persona');
  assert.equal(p.guest.profile, null);
  const v = visitorFromProfile(p['pro-plus-pending'].profile);
  assert.equal(v.package, 'PRO_PLUS');
  assert.equal(v.isMember, true);
  assert.equal(v.safePlayApproved, false);
  assert.ok(v.age >= 39 && v.age <= 40);
});

test('personas from a replica of GET /v1/profile/lightweight', async () => {
  const { personasFromSheet } = await import('../../../scripts/visitor/visitor.js');
  const p = personasFromSheet({
    data: [
      { ID: 'signed-out', Label: 'Signed out', 'Signed In': 'false' },
      {
        ID: 'pro-plus', Label: 'Pro Plus', 'membership.status': 'ACTIVE', 'membership.packageCode': 'PRO_PLUS', safePlayStatus: 'APPROVED', dateOfBirth: '1980-05-01', isSchoolPartner: 'false',
      },
      {
        ID: 'teen', Label: 'Teen', 'membership.status': '', safePlayStatus: 'NOTSTARTED', dateOfBirth: `${new Date().getFullYear() - 16}-01-01`,
      },
    ],
  });
  assert.equal(p['signed-out'].profile, null);
  const v = visitorFromProfile(p['pro-plus'].profile);
  assert.equal(v.package, 'PRO_PLUS');
  assert.equal(v.safePlayApproved, true);
  assert.equal(v.schoolPartner, false);
  assert.equal(visitorFromProfile(p.teen.profile).under18, true);
  assert.equal(visitorFromProfile(p.teen.profile).isMember, false);
});
