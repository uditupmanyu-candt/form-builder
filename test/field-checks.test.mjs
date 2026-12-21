/*
 * Unit tests for the form-container field checks that need no browser: Pattern compiling, the
 * name rule, the phone rules per country and the messages source. Run: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

// form-utils.js imports scripts/aem.js, which sets up `window.hlx` when loaded
globalThis.window = globalThis.window || {
  origin: 'http://localhost',
  location: {
    hostname: 'localhost', href: 'http://localhost/', search: '', origin: 'http://localhost',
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

const { compilePattern } = await import('../blocks/form-container/form-utils.js');
const { isValidPhone, phoneCountry } = await import('../blocks/form-container/phone.js');
const { msg, setMessages, DEFAULT_MESSAGES } = await import('../blocks/form-container/messages.js');

test('Pattern matches the whole value', () => {
  const p = compilePattern('[A-Z]{2}\\d{4}');
  assert.ok(p.test('AB1234'));
  assert.ok(!p.test('xAB1234'));
  assert.ok(!p.test('AB12345'));
});

test('Pattern accepts its own ^ $ anchors and /…/i', () => {
  assert.ok(compilePattern('^\\d{3}$').test('123'));
  assert.ok(!compilePattern('^\\d{3}$').test('1234'));
  assert.ok(compilePattern('/[a-z]+/i').test('ABC'));
});

test('a Pattern that cannot be read is ignored, with a reason', () => {
  let reason = '';
  assert.equal(compilePattern('[a-z', (r) => { reason = r; }), null);
  assert.ok(reason.length > 0);
  assert.equal(compilePattern('/x/g', () => {}), null);
  assert.equal(compilePattern(''), null);
});

test('name: letters (any language), spaces, hyphens, apostrophes', () => {
  const re = /^(?=.*\p{L})[\p{L}\p{M} '’-]+$/u; // same as CONSTRAINTS.name in form-text.js
  ['Mary-Jane', 'O\'Brien', 'O’Brien', 'José Luis', 'Zoë', '李'].forEach((v) => assert.ok(re.test(v), v));
  ['R2D2', '---', '\' ', 'Ann.', 'a@b'].forEach((v) => assert.ok(!re.test(v), v));
});

const PHONES = [
  ['US', '5125550107', true], ['US', '(512) 555-0107', true], ['US', '+1 512 555 0107', true],
  ['US', '1-512-555-0107', true], ['US', '512.555.0107', true],
  ['US', '----------', false], ['US', '(((((((((((', false], ['US', '0125550107', false],
  ['US', '512555010', false], ['US', '+44 7700 900123', false],
  ['CA', '416.555.0123', true],
  ['GB', '07700 900123', true], ['GB', '+44 7700 900123', true], ['GB', '0044 7700 900123', true],
  ['GB', '7700900123', false], ['GB', '0770090012', false],
  ['IN', '98765 43210', true], ['IN', '+91 98765 43210', true], ['IN', '098765 43210', true],
  ['IN', '5876543210', false],
  ['INTL', '+49 30 1234567', true], ['INTL', '030 1234567', false], ['DE', '+49 30 1234567', true],
];

PHONES.forEach(([country, value, valid]) => {
  test(`phone ${country} ${JSON.stringify(value)} is ${valid ? 'valid' : 'invalid'}`, () => {
    assert.equal(isValidPhone(value, phoneCountry(country)), valid);
  });
});

test('phone country: field, then site default, then US', () => {
  assert.equal(phoneCountry('', ''), 'US');
  assert.equal(phoneCountry('', 'in'), 'IN');
  assert.equal(phoneCountry('gb', 'in'), 'GB');
  assert.equal(phoneCountry('uk'), 'GB');
  assert.equal(phoneCountry('fr'), 'INTL');
});

test('messages: defaults, site overrides, placeholders', () => {
  setMessages([]);
  assert.equal(msg('required'), 'This field is required');
  assert.equal(msg('min-chars', { min: 3 }), 'Please enter at least 3 characters');
  setMessages([
    { key: 'required', value: 'Champ obligatoire' },
    { key: 'not-a-key', value: 'x' },
    { key: 'email', value: '   ' },
  ]);
  assert.equal(msg('required'), 'Champ obligatoire');
  assert.equal(msg('email'), DEFAULT_MESSAGES.email);
  assert.equal(msg('not-a-key'), 'not-a-key');
  setMessages([]);
});
