/* Unit tests for blocks/form-container/conditions.js (shared by the block and the builder). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clauseLine, conditionNames, makeCondition, parseClause, parseConditions, testClause,
} from '../../../blocks/form-container/conditions.js';

const run = (cell, values, op = '') => makeCondition(cell, op)((n) => values[n]);

test('existing syntax keeps its meaning', () => {
  assert.equal(run('role = HEAD', { role: 'HEAD' }), true);
  assert.equal(run('role = HEAD', { role: 'ASSIST' }), false);
  assert.equal(run('role != HEAD', { role: 'ASSIST' }), true);
  assert.equal(run('phone = ', { phone: '' }), true);
  assert.equal(run('phone != ', { phone: '555' }), true);
  assert.equal(run('phone = ', {}), true);
  assert.equal(run('topics = news', { topics: ['news', 'events'] }), true);
  assert.equal(run('topics != news', { topics: ['events'] }), true);
  assert.equal(run('a = 1\nb = 2', { a: '1', b: '3' }), false);
  assert.equal(run('a = 1\nb = 2', { a: '1', b: '3' }, 'OR'), true);
  assert.equal(run('a = 1\nb = 2', { a: '1', b: '3' }, '||'), true);
  assert.equal(makeCondition('', ''), null);
  // values may contain spaces and '=' after the operator
  assert.equal(run('note = a = b', { note: 'a = b' }), true);
  // an empty field is not "false" (as before)
  assert.equal(run('newsletter = false', {}), false);
});

test('checkboxes: an empty value means nothing ticked (fixed)', () => {
  assert.equal(run('topics = ', { topics: [] }), true);
  assert.equal(run('topics = ', { topics: ['news'] }), false);
  assert.equal(run('topics != ', { topics: ['news'] }), true);
});

test('numbers', () => {
  assert.equal(run('visitor.age >= 18', { 'visitor.age': 18 }), true);
  assert.equal(run('visitor.age >= 18', { 'visitor.age': 17 }), false);
  assert.equal(run('visitor.age < 18', { 'visitor.age': '12' }), true);
  assert.equal(run('visitor.age > 18', { 'visitor.age': '' }), false);
  assert.equal(run('visitor.age > abc', { 'visitor.age': 40 }), false);
  assert.equal(run('visitor.tierOrder <= 1', { 'visitor.tierOrder': -1 }), true);
});

test('true / false, bare names and not', () => {
  const v = { 'visitor.isMember': true, 'visitor.under18': false };
  assert.equal(run('visitor.isMember = true', v), true);
  assert.equal(run('visitor.isMember = TRUE', v), true);
  assert.equal(run('visitor.under18 = false', v), true);
  assert.equal(run('visitor.isMember', v), true);
  assert.equal(run('visitor.under18', v), false);
  assert.equal(run('not visitor.isMember', v), false);
  assert.equal(run('not visitor.under18', v), true);
  assert.equal(run('not role = HEAD', { role: 'ASSIST' }), true);
  assert.equal(run('NOT visitor.age >= 18', { 'visitor.age': 12 }), true);
  assert.equal(run('visitor.isMember\nvisitor.age >= 18', { 'visitor.isMember': true, 'visitor.age': 30 }), true);
});

test('round trip: parse → line keeps the author\'s wording', () => {
  ['role = HEAD', 'role != HEAD', 'phone = ', 'phone != ', 'visitor.age >= 18', 'visitor.isMember',
    'not visitor.isMember', 'not role = HEAD'].forEach((l) => {
    assert.equal(clauseLine(parseClause(l)), l);
  });
});

test('unreadable lines are reported, not guessed', () => {
  const { clauses, unreadable } = parseConditions('role = HEAD\nthis is not a rule\nnot');
  assert.equal(clauses.length, 1);
  assert.deepEqual(unreadable, ['this is not a rule', 'not']);
  assert.deepEqual(conditionNames('visitor.age >= 18\nrole = HEAD'), ['visitor.age', 'role']);
  assert.equal(testClause({ op: '=', value: 'x' }, undefined), false);
});
