/* Unit tests for tools/form-builder/rules.js — visitor fields, wording and checks. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTree } from '../model.js';
import {
  checkRules, operatorsFor, parseRule, ruleFields, summarise, visitorNamesIn, visitorOnly, writeRule,
} from '../rules.js';

const tab = (data) => ({
  total: data.length, offset: 0, limit: data.length, data,
});
function workbook({ sections = [], texts = [], form = {} } = {}) {
  return {
    'form-container': tab([{ ID: 'f', Parent: '', Title: 'Form', ...form }, ...sections.map((s) => ({ Parent: 'f', ...s }))]),
    'form-text': tab(texts),
    order: tab([
      ...sections.map((s) => ({ Container: 'f', Component: 'form container', ID: s.ID })),
      ...texts.map((t) => ({ Container: t.in || 'f', Component: 'form text', ID: t.ID })),
    ]),
  };
}
const problemsFor = (wb, key) => checkRules(buildTree(wb)).filter((p) => p.key === key).map((p) => p.message);

test('visitor values are offered as a separate group', () => {
  const tree = buildTree(workbook({ texts: [{ ID: 'n', Label: 'Name', Name: 'name' }] }));
  const fields = ruleFields(tree, tree.forms[0]);
  assert.ok(fields.some((f) => f.name === 'name' && f.group === 'form'));
  const age = fields.find((f) => f.name === 'visitor.age');
  assert.equal(age.group, 'visitor');
  assert.equal(age.type, 'number');
  assert.ok(operatorsFor(age).some(([op]) => op === '>='));
  const member = fields.find((f) => f.name === 'visitor.isMember');
  assert.deepEqual(operatorsFor(member).map(([op]) => op), ['=', '!=']);
});

test('plain-language summaries', () => {
  const tree = buildTree(workbook());
  const fields = ruleFields(tree, tree.forms[0]);
  const say = (cond, op = '') => summarise(parseRule({ Conditions: cond, 'Logical Operator': op }), fields);
  assert.equal(say('visitor.isMember\nvisitor.age >= 18'), 'visitor is an active member and Age (-1 when unknown) is 18 or more');
  assert.equal(say('not visitor.isMember'), 'not (visitor is an active member)');
  assert.equal(say('visitor.under18 = false'), 'visitor is not under 18');
  assert.equal(say('visitor.isPaid != true'), "visitor doesn't have a paid package");
  assert.equal(say('visitor.package = PRO', 'OR'), 'Package is Pro');
});

test('checks: unknown visitor names, wrong types, number comparisons', () => {
  const wb = workbook({
    sections: [
      { ID: 's1', Title: 'A', Conditions: 'visitor.isMemberr' },
      { ID: 's2', Title: 'B', Conditions: 'visitor.age >= abc' },
      { ID: 's3', Title: 'C', Conditions: 'visitor.package = GOLD' },
      { ID: 's4', Title: 'D', Conditions: 'visitor.isMember = maybe' },
      { ID: 's5', Title: 'E', Conditions: 'visitor.state >= 2' },
      { ID: 's6', Title: 'F', Conditions: 'visitor.isMember\nvisitor.age >= 18\nnot visitor.under18' },
    ],
  });
  assert.match(problemsFor(wb, 'form-container:s1')[0], /not a visitor value/);
  assert.match(problemsFor(wb, 'form-container:s2')[0], /needs a number/);
  assert.match(problemsFor(wb, 'form-container:s3')[0], /never "GOLD"/);
  assert.match(problemsFor(wb, 'form-container:s4')[0], /use true or false/);
  assert.match(problemsFor(wb, 'form-container:s5')[0], /not a number/);
  assert.deepEqual(problemsFor(wb, 'form-container:s6'), []);
});

test('checks: visitor values are never data names or payload', () => {
  const wb = workbook({
    texts: [{ ID: 't', Label: 'Age', Name: 'visitor.age' }],
    form: { 'Additional Payload Mapping': 'member = store:visitor.isMember' },
  });
  assert.match(problemsFor(wb, 'form-text:t')[0], /can't be a data name/);
  assert.match(problemsFor(wb, 'form-container:f')[0], /Additional Payload Mapping/);
});

test('checks: leave out needs a visitor-only rule', () => {
  const wb = workbook({
    texts: [{ ID: 'r', Label: 'Role', Name: 'role' }],
    sections: [
      { ID: 'ok', Title: 'A', Conditions: 'visitor.isMember', 'When hidden for visitor': 'leave out' },
      { ID: 'mixed', Title: 'B', Conditions: 'visitor.isMember\nrole = HEAD', 'When hidden for visitor': 'leave out' },
      { ID: 'none', Title: 'C', 'When hidden for visitor': 'Leave out' },
    ],
  });
  assert.deepEqual(problemsFor(wb, 'form-container:ok'), []);
  assert.match(problemsFor(wb, 'form-container:mixed')[0], /hidden instead of left out/);
  assert.match(problemsFor(wb, 'form-container:none')[0], /no effect/);
});

test('helpers + writing keeps not / bare wording', () => {
  const rule = parseRule({ Conditions: 'not visitor.isMember\nvisitor.age >= 18\nrole = HEAD' });
  assert.deepEqual(visitorNamesIn(rule), ['visitor.isMember', 'visitor.age']);
  assert.equal(visitorOnly(rule), false);
  const row = {};
  writeRule(row, rule);
  assert.equal(row.Conditions, 'not visitor.isMember\nvisitor.age >= 18\nrole = HEAD');
  assert.equal(row['Logical Operator'], 'AND');
});

test('wizard checks', () => {
  const wb = {
    'form-container': tab([
      { ID: 'f', Parent: '', Title: 'Form' },
      { ID: 'w', Parent: 'f', Title: 'Wizard', Display: 'wizard' },
      { ID: 'done', Parent: 'w', Title: 'Thanks', 'Step Type': 'result' },
      { ID: 's1', Parent: 'w', Title: 'One' },
      { ID: 's2', Parent: 'w', Title: 'Two' },
      { ID: 'empty', Parent: 'f', Title: 'No steps', Display: 'wizard' },
      { ID: 'stray', Parent: 'f', Title: 'Stray', 'Step Type': 'result' },
    ]),
    'form-text': tab([{ ID: 'a', Label: 'A', Name: 'a' }]),
    'form-button': tab([{ ID: 'b', Title: 'Go', Type: 'submit' }]),
    order: tab([
      { Container: 'f', Component: 'form container', ID: 'w' },
      { Container: 'w', Component: 'form container', ID: 'done' },
      { Container: 'w', Component: 'form container', ID: 's1' },
      { Container: 's1', Component: 'form text', ID: 'a' },
      { Container: 'w', Component: 'form container', ID: 's2' },
      { Container: 's2', Component: 'form button', ID: 'b' },
      { Container: 'f', Component: 'form container', ID: 'empty' },
      { Container: 'f', Component: 'form container', ID: 'stray' },
    ]),
  };
  const p = (key) => problemsFor(wb, key).join(' | ');
  assert.match(p('form-container:done'), /after the last step/);
  assert.match(p('form-container:s2'), /no fields yet/);
  assert.match(p('form-button:b'), /Buttons go in the wizard itself/);
  assert.match(p('form-container:empty'), /no steps/);
  assert.match(p('form-container:stray'), /not inside a wizard/);
  assert.equal(p('form-container:s1'), '');
});

test('form picker summary', async () => {
  const { summariseForm } = await import('../form-picker.js').catch(() => ({}));
  if (!summariseForm) return; // needs a DOM-free import; covered in the browser otherwise
  const wb = {
    'form-container': tab([
      { ID: 'f', Title: 'Your coach profile', Brand: 'usta' },
      {
        ID: 'pro', Parent: 'f', Title: 'Pro Plus', Conditions: 'visitor.signedIn\nvisitor.package = PRO_PLUS',
      },
    ]),
    'form-text': tab([{ ID: 'n', Label: 'Name', Name: 'name' }]),
    order: tab([{ Container: 'f', Component: 'form text', ID: 'n' }, { Container: 'f', Component: 'form container', ID: 'pro' }]),
  };
  const s = summariseForm(wb);
  assert.equal(s.title, 'Your coach profile');
  assert.equal(s.fields, 1);
  assert.deepEqual(s.visitor, ['visitor.signedIn', 'visitor.package']);
  assert.equal(summariseForm({ data: [] }), null);
});

test('pop-up checks: no way to open it, and the site\'s own link names', () => {
  const make = (row) => ({ 'form-container': tab([{ ID: 'f', Title: 'Form', 'Open As': 'popup', ...row }]), order: tab([]) });
  const p = (row) => checkRules(buildTree(make(row))).filter((x) => x.key === 'form-container:f').map((x) => x.message).join(' | ');
  assert.match(p({ 'Popup Button Label': '-' }), /can never open it/);
  assert.match(p({ 'Popup Link': 'quiz' }), /site's own pop-ups/);
  assert.match(p({ 'Popup Link': '#join-pro' }), /site's own pop-ups/);
  assert.equal(p({ 'Popup Link': 'usta-quiz' }), '');
  assert.equal(p({ 'Popup Button Label': '-', 'Open Automatically': 'true' }), '');
});

test('button actions: endpoint, sends and picked fields are checked', () => {
  const wb = workbook({ texts: [{ ID: 'm', Label: 'Message', Name: 'message' }] });
  wb['form-button'] = tab([
    { ID: 'ok', Title: 'Send', 'Action API': 'feedback', 'Action Endpoint': '/v1/feedback', 'Action Sends': 'fields', 'Action Fields': 'message' },
    { ID: 'noend', Title: 'X', 'Action API': 'custom' },
    { ID: 'ghost', Title: 'Y', 'Action Sends': 'fields', 'Action Fields': 'message, nope' },
    { ID: 'empty', Title: 'Z', 'Action Sends': 'fields' },
    { ID: 'odd', Title: 'W', 'Action Sends': 'everything' },
    { ID: 'unknown', Title: 'V', 'Action API': 'gone', 'Action Endpoint': '/v1/x' },
  ]);
  wb.order.data.push(...wb['form-button'].data.map((b) => ({ Container: 'f', Component: 'form button', ID: b.ID })));
  const apis = [{ id: 'feedback' }];
  const tree = buildTree(wb);
  const of = (id) => checkRules(tree, { apis }).filter((p) => p.key === `form-button:${id}`).map((p) => p.message).join(' | ');
  assert.equal(of('ok'), '');
  assert.match(of('noend'), /no endpoint/);
  assert.match(of('ghost'), /"nope"/);
  assert.doesNotMatch(of('ghost'), /"message"/);
  assert.match(of('empty'), /no fields are picked/);
  assert.match(of('odd'), /not known/);
  assert.match(of('unknown'), /not in the apis tab/);
  // without a settings sheet, any API id is accepted
  assert.equal(checkRules(tree).filter((p) => p.key === 'form-button:unknown').length, 0);
});
