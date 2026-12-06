/* Unit tests for blocks/form-container/include.js (sub-forms). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expandIncludes, sameForm } from '../../../blocks/form-container/include.js';

const tab = (data) => ({
  total: data.length, offset: 0, limit: data.length, data,
});
const address = {
  'form-container': tab([
    { ID: 'addr', Title: 'Address', 'Data Submission Endpoint': '/secret' },
    { ID: 'more', Parent: 'addr', Title: 'More' },
  ]),
  'form-text': tab([{ ID: 'city', Label: 'City', Name: 'address.city' }, { ID: 'zip', Label: 'ZIP', Name: 'address.zip' }]),
  'form-button': tab([{ ID: 'save', Title: 'Save' }]),
  order: tab([
    { Container: 'addr', Component: 'form text', ID: 'city' },
    { Container: 'addr', Component: 'form container', ID: 'more' },
    { Container: 'more', Component: 'form text', ID: 'zip' },
    { Container: 'addr', Component: 'form button', ID: 'save' },
  ]),
};
const host = (include) => ({
  'form-container': tab([{ ID: 'f', Title: 'Sign up' }]),
  'form-text': tab([{ ID: 'name', Label: 'Name', Name: 'name' }]),
  'form-include': tab([{ ID: 'home', Source: '/forms/address.json', ...include }]),
  order: tab([
    { Container: 'f', Component: 'form text', ID: 'name' },
    { Container: 'f', Component: 'form include', ID: 'home', 'Desktop Cols': '6' },
  ]),
});
const forms = { '/forms/address.json': address };
const load = async (p) => (forms[p] ? JSON.parse(JSON.stringify(forms[p])) : null);
const ids = (wb, t) => wb[t].data.map((r) => r.ID);

test('a whole sub-form becomes a section with prefixed IDs and the same data names', async () => {
  const wb = await expandIncludes(host({}), { source: '/forms/signup', load });
  assert.deepEqual(ids(wb, 'form-container'), ['f', 'home', 'home--more']);
  const wrapper = wb['form-container'].data[1];
  assert.equal(wrapper.Parent, 'f');
  assert.equal(wrapper.Title, 'Address');
  assert.equal('Data Submission Endpoint' in wrapper, false, 'the sub-form\'s endpoint is not copied');
  assert.deepEqual(wb['form-text'].data.map((r) => [r.ID, r.Name]), [['name', 'name'], ['home--city', 'address.city'], ['home--zip', 'address.zip']]);
  assert.deepEqual(wb.order.data.map((o) => `${o.Container}/${o.Component}/${o.ID}`), [
    'f/form text/name', 'f/form container/home', 'home/form text/home--city', 'home/form container/home--more',
    'home--more/form text/home--zip', 'home/form button/home--save']);
  assert.equal(wb.order.data[1]['Desktop Cols'], '6', 'the include keeps its width');
  assert.deepEqual(wb['form-include'].data, []);
});

test('one section, a title override and no buttons', async () => {
  const wb = await expandIncludes(host({ Section: 'more', Title: '-', 'Without Buttons': 'true' }), { load });
  assert.deepEqual(ids(wb, 'form-container'), ['f', 'home']);
  assert.equal(wb['form-container'].data[1].Title, '');
  assert.deepEqual(ids(wb, 'form-text'), ['name', 'home--zip']);
  const all = await expandIncludes(host({ 'Without Buttons': 'yes' }), { load });
  assert.equal((all['form-button']?.data || []).length, 0);
});

test('rules on the include apply to its section', async () => {
  const wb = await expandIncludes(host({ Conditions: 'visitor.isMember', 'When hidden for visitor': 'leave out' }), { load });
  const wrapper = wb['form-container'].data[1];
  assert.equal(wrapper.Conditions, 'visitor.isMember');
  assert.equal(wrapper['When hidden for visitor'], 'leave out');
});

test('missing sources, self includes and loops are skipped with a warning', async () => {
  const warnings = [];
  const warn = (m) => warnings.push(m);
  const missing = await expandIncludes(host({ Source: '/forms/nope.json' }), { load, warn });
  assert.deepEqual(ids(missing, 'form-container'), ['f']);
  assert.equal(missing.order.data.length, 1);
  const self = await expandIncludes(host({ Source: '/forms/signup' }), { source: '/forms/signup.json', load, warn });
  assert.deepEqual(ids(self, 'form-container'), ['f']);
  // a → b → a
  forms['/forms/a.json'] = host({ ID: 'b', Source: '/forms/b.json' });
  forms['/forms/a.json'].order.data[1].ID = 'b';
  forms['/forms/b.json'] = host({ ID: 'a', Source: '/forms/a.json' });
  forms['/forms/b.json'].order.data[1].ID = 'a';
  const loop = await expandIncludes(forms['/forms/a.json'], { source: '/forms/a', load, warn });
  assert.ok(ids(loop, 'form-container').includes('b'));
  assert.ok(!ids(loop, 'form-container').some((i) => i.startsWith('b--a')), 'b does not include a again');
  assert.equal(warnings.length, 3, warnings.join('\n'));
});

test('sameForm', () => {
  assert.ok(sameForm('/forms/a', '/forms/a.json'));
  assert.ok(sameForm('https://x.aem.page/forms/a.json', '/forms/a'));
  assert.ok(!sameForm('/forms/a', '/forms/b'));
  assert.ok(!sameForm('', ''));
});
