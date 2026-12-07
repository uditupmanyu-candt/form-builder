/*
 * "Show when" conditions — ONE parser shared by the form-container block (form-utils.js) and
 * the Form Builder (tools/form-builder/rules.js), so the builder and the site always read a rule
 * the same way. Pure functions, no imports, no DOM.
 *
 * Conditions cell: one clause per line, joined by the Logical Operator cell (OR / || = any,
 * anything else = all). Every rule written before this file keeps its meaning.
 *   name = value          is (an empty value means "is empty")
 *   name != value         is not (an empty value means "is not empty")
 *   name >= 18            number comparisons: >=  >  <=  <   (false unless both are numbers)
 *   name = true / false   yes / no values (the visitor's true/false values, checkboxes …)
 *   name                  short for `name = true`
 *   not <clause>          the opposite, e.g. `not visitor.isMember`, `not role = HEAD`
 * For a list value (ticked checkboxes) `=` means "includes".
 * `name` is a field's data name, a pre-fill value, or a visitor value (`visitor.age`).
 */

const NAME = '[\\w.[\\]-]+';
const CLAUSE = new RegExp(`^(not\\s+)?(${NAME})\\s*(>=|<=|!=|=|>|<)\\s*(.*)$`, 'i');
const BARE = new RegExp(`^(not\\s+)?(${NAME})$`, 'i');

export const NUMBER_OPS = ['>=', '>', '<=', '<'];

/**
 * One line → { field, op, value, not, bare } (null when it can't be read).
 * `bare` = written without an operator (`visitor.isMember`), kept so rewriting a rule keeps
 * the author's wording.
 */
export function parseClause(line) {
  const l = String(line ?? '').trim();
  if (!l) return null;
  const m = l.match(CLAUSE);
  if (m) {
    return {
      field: m[2], op: m[3], value: m[4].trim(), not: !!m[1], bare: false,
    };
  }
  const b = l.match(BARE);
  if (b && !/^not$/i.test(b[2])) {
    return {
      field: b[2], op: '=', value: 'true', not: !!b[1], bare: true,
    };
  }
  return null;
}

/** A clause → its sheet line (the inverse of parseClause). */
export function clauseLine({
  field, op, value = '', not = false, bare = false,
}) {
  const prefix = not ? 'not ' : '';
  if (bare && op === '=' && value === 'true') return `${prefix}${field}`;
  // `name = ` (empty) keeps its trailing space, as authors have always written it
  return `${prefix}${`${field} ${op} ${value}`.trimEnd()}${value ? '' : ' '}`;
}

const isNumber = (v) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));

/** Does one clause hold for `actual`? */
export function testClause({
  op, value, not = false,
}, actual) {
  let hit;
  if (NUMBER_OPS.includes(op)) {
    if (!isNumber(actual) || !isNumber(value)) hit = false;
    else {
      const a = Number(actual);
      const b = Number(value);
      hit = {
        '>=': a >= b, '>': a > b, '<=': a <= b, '<': a < b,
      }[op];
    }
  } else {
    const yesNo = /^(true|false)$/i.test(value);
    const same = (x) => (yesNo ? String(x ?? '').toLowerCase() === value.toLowerCase() : String(x ?? '') === value);
    // a list (ticked checkboxes) "includes"; an empty value on a list = nothing ticked
    let found;
    if (!Array.isArray(actual)) found = same(actual);
    else found = value ? actual.some(same) : actual.length === 0;
    hit = op === '!=' ? !found : found;
  }
  return not ? !hit : hit;
}

export const isAnyOperator = (op) => /^(or|\|\|)$/i.test(String(op ?? '').trim());

/**
 * Conditions cell → { clauses, unreadable } (one entry per non-empty line).
 */
export function parseConditions(cell) {
  const clauses = [];
  const unreadable = [];
  String(cell ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .forEach((line) => {
      const c = parseClause(line);
      if (c) clauses.push(c);
      else unreadable.push(line);
    });
  return { clauses, unreadable };
}

/**
 * Conditions cell + Logical Operator → predicate over a value getter, or null when there is
 * no rule. Lines that can't be read are ignored (the builder shows them as problems).
 */
export function makeCondition(conditionsCell, operator) {
  const { clauses } = parseConditions(conditionsCell);
  if (!clauses.length) return null;
  const any = isAnyOperator(operator);
  return (valueOf) => {
    const results = clauses.map((c) => testClause(c, valueOf(c.field)));
    return any ? results.some(Boolean) : results.every(Boolean);
  };
}

/** The names a Conditions cell reads (e.g. to know whether a rule needs visitor data). */
export const conditionNames = (cell) => parseConditions(cell).clauses.map((c) => c.field);
