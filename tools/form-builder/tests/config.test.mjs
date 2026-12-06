/* Unit tests for tools/form-builder/config.js — run: node --test tools/form-builder/tests/ */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_STARTERS, DEFAULT_FOLDER, defaultConfig, loadConfig, parseConfig, presetsFor, startFolder,
  upsertPresetRow,
} from '../config.js';

const sheet = (tabs) => Object.fromEntries(Object.entries(tabs).map(([k, data]) => [k, {
  total: data.length, offset: 0, limit: data.length, data,
}]));

test('no sheet → built-in defaults', async () => {
  const config = await loadConfig(async () => { throw new Error('No sheet at this path.'); });
  assert.equal(config.fromSheet, false);
  assert.deepEqual(config.warnings, []);
  assert.equal(config.settings.defaultFolder, DEFAULT_FOLDER);
  assert.equal(presetsFor(config).length, BUILT_IN_STARTERS.length);
});

test('unreadable sheet → defaults with a warning', async () => {
  const config = await loadConfig(async () => { throw new Error('Could not load the sheet (500).'); });
  assert.equal(config.warnings.length, 1);
  assert.equal(presetsFor(config).length, BUILT_IN_STARTERS.length);
});

test('brands, settings and presets are read and validated', () => {
  const config = parseConfig(sheet({
    brands: [
      { ID: 'usta', Label: 'USTA', 'Default Folder': 'forms/usta/' },
      { ID: 'Net Gen', Label: 'bad id' },
      { ID: 'usta', Label: 'dup' },
      { ID: 'ngen', Label: 'Net Generation' },
    ],
    settings: [
      { key: 'default-brand', value: 'usta' },
      { key: 'default-folder', value: '/forms' },
      { key: 'allow-blank', value: 'false' },
      { key: 'profile-endpoint', value: 'http://insecure.example.com/p' },
      { key: 'colour', value: 'red' },
    ],
    presets: [
      {
        ID: 'contact', Label: 'Contact', Source: '/forms/presets/contact', Order: '2',
      },
      {
        ID: 'signup', Label: 'Coach sign-up', Source: '/forms/presets/signup.json', Brands: 'usta', Order: '1',
      },
      { ID: 'blank', Source: 'starter:blank', Order: '0' },
      { ID: 'nope', Source: 'starter:contact' }, // only Blank is built in now
      { ID: 'rel', Source: 'forms/x' },
      { ID: 'ng', Source: '/forms/ng', Brands: 'ngen, ghost' },
    ],
  }));
  assert.deepEqual(config.brands.map((b) => b.id), ['usta', 'ngen']);
  assert.equal(config.brands[0].defaultFolder, '/forms/usta');
  assert.equal(config.settings.defaultBrand, 'usta');
  assert.equal(config.settings.allowBlank, false);
  assert.equal(config.settings.profileEndpoint, '');
  assert.equal(config.presets.length, 4);
  assert.equal(config.presets.find((p) => p.id === 'signup').source, '/forms/presets/signup');
  assert.equal(config.presets.find((p) => p.id === 'contact').source, '/forms/presets/contact');
  // warnings: bad id, dup brand, insecure endpoint, unknown setting, unknown starter, relative source, ghost brand
  assert.equal(config.warnings.length, 7, config.warnings.join('\n'));

  // brand filter + order + allow-blank=false hides Blank
  assert.deepEqual(presetsFor(config, 'usta').map((p) => p.id), ['signup', 'contact']);
  assert.deepEqual(presetsFor(config, 'ngen').map((p) => p.id), ['contact', 'ng']);
  assert.deepEqual(presetsFor(config).map((p) => p.id), ['contact']);
});

test('start folder: brand, then site, then built-in default', () => {
  const config = parseConfig(sheet({
    brands: [{ ID: 'a', 'Default Folder': '/forms/a' }, { ID: 'b' }],
    settings: [{ key: 'default-folder', value: '/forms' }],
  }));
  assert.equal(startFolder(config, 'a'), '/forms/a');
  assert.equal(startFolder(config, 'b'), '/forms');
  assert.equal(startFolder(defaultConfig(), 'a'), DEFAULT_FOLDER);
});

test('a sheet without a presets tab keeps the built-in starters', () => {
  const config = parseConfig(sheet({ brands: [{ ID: 'a' }] }));
  assert.equal(config.presets.length, BUILT_IN_STARTERS.length);
});

test('upsertPresetRow adds a presets tab (keeping built-ins) and updates rows in place', () => {
  const wb = upsertPresetRow(sheet({ brands: [{ ID: 'a' }] }), {
    id: 'signup', label: 'Sign-up', source: '/forms/presets/signup', brands: ['a'],
  });
  const ids = wb.presets.data.map((r) => r.ID);
  assert.ok(ids.includes('blank') && ids.includes('signup'));
  const again = upsertPresetRow(wb, {
    id: 'signup', label: 'Sign-up v2', source: '/forms/presets/signup', brands: [], order: 5,
  });
  const row = again.presets.data.find((r) => r.ID === 'signup');
  assert.equal(row.Label, 'Sign-up v2');
  assert.equal(again.presets.data.filter((r) => r.ID === 'signup').length, 1);
  assert.deepEqual(parseConfig(again).presets.find((p) => p.id === 'signup').brands, []);
});

test('apis tab: what a button can trigger', () => {
  const config = parseConfig(sheet({
    apis: [
      { ID: 'feedback', Label: 'Send feedback', Method: 'post', Endpoint: '/v1/feedback' },
      { ID: 'account', Method: 'PUT', Endpoint: '/v1/profile/me/account', 'API Base': 'https://services.example.com' },
      { ID: 'bad', Method: 'FETCH', Endpoint: '/x' },
      { ID: 'rel', Endpoint: 'v1/x' },
      { ID: 'feedback', Endpoint: '/dup' },
    ],
  }));
  assert.deepEqual(config.apis.map((a) => `${a.id} ${a.method} ${a.endpoint}`), ['feedback POST /v1/feedback', 'account PUT /v1/profile/me/account']);
  assert.equal(config.apis[1].label, 'PUT /v1/profile/me/account');
  assert.equal(config.apis[1].base, 'https://services.example.com');
  assert.equal(config.warnings.length, 3);
  assert.deepEqual(defaultConfig().apis, []);
});
