/*
 * Form Builder — "Show when" rules.
 *
 * A rule lives in two sheet cells, exactly as the form-container block reads them
 * (form-utils.js makeCondition):
 *   Conditions        one clause per line: `name = value`, `name != value`;
 *                     an empty value means "is empty" (`name = `) / "is not empty" (`name != `)
 *   Logical Operator  OR / || = ANY clause; anything else (AND, blank) = ALL clauses
 * A clause's name is a field's data name ("Saved as"; for choices: API Element Name, else
 * Element name) in the SAME form, or a value from the form's pre-fill data. For checkboxes
 * `=` means "is ticked" (the block tests the value list). Pure logic, no DOM.
 */
import {
  COMPONENT_TABS, keyOf, rows, text,
} from './model.js';
import {
  NUMBER_OPS, clauseLine, isAnyOperator, parseConditions,
} from '../../blocks/form-container/conditions.js';
import { VISITOR_FIELDS, VISITOR_PREFIX } from '../../scripts/visitor/visitor.js';

const isAny = isAnyOperator;
export const isVisitorName = (name) => text(name).startsWith(VISITOR_PREFIX);

/* ------------------------------------------------------------------------------------ */
/* read / write                                                                         */
/* ------------------------------------------------------------------------------------ */

/**
 * Cells → { clauses: [{ field, op, value, not, bare }], match: 'all'|'any', unreadable: [lines] }
 * (the same parser the block uses: blocks/form-container/conditions.js).
 */
export function parseRule(row) {
  const { clauses, unreadable } = parseConditions(row?.Conditions);
  return { clauses, unreadable, match: isAny(row?.['Logical Operator']) ? 'any' : 'all' };
}

const lineOf = clauseLine;

/**
 * Rule → cells. Writes the same syntax the sheets already use (`role = HEAD`), keeps lines
 * the builder could not read, and leaves the operator cell alone when nothing changes.
 */
export function writeRule(row, { clauses, match, unreadable = [] }) {
  const usable = clauses.filter((c) => text(c.field));
  const lines = [...usable.map(lineOf), ...unreadable];
  row.Conditions = lines.join('\n');
  if (!lines.length) {
    if (text(row['Logical Operator']) && !isAny(row['Logical Operator'])) return; // keep as authored
    row['Logical Operator'] = '';
    return;
  }
  if (match === 'any') row['Logical Operator'] = 'OR';
  else if (isAny(row['Logical Operator']) || (!text(row['Logical Operator']) && lines.length > 1)) {
    row['Logical Operator'] = 'AND';
  }
}

/* ------------------------------------------------------------------------------------ */
/* the fields a rule can use                                                            */
/* ------------------------------------------------------------------------------------ */

export function parseOptions(cell) {
  return String(cell ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .map((l) => {
      const at = l.lastIndexOf('|');
      if (at < 0) return { label: l, value: l };
      return { label: l.slice(0, at).trim(), value: l.slice(at + 1).trim() };
    });
}

/** The data name the block gives a field (what rules refer to). */
export function dataName(node) {
  if (!node?.row || node.type !== 'field') return '';
  const { row } = node;
  if (node.kind === 'form-options') return text(row['API Element Name']) || text(row['Element name']);
  if (node.kind === 'form-button') return '';
  return text(row.Name);
}

const labelCol = (kind) => (kind === 'form-text' ? 'Label' : 'Title');

/** Top-level form a node belongs to. */
export function formOf(tree, node) {
  let n = node;
  while (n && n.type !== 'form') n = tree.nodes.get(keyOf('form-container', n.parentId));
  return n || null;
}

/** All nodes under a container, depth first, in outline order. */
export function descendants(node) {
  const out = [];
  const walk = (n) => (n.children || []).forEach((c) => { out.push(c); walk(c); });
  walk(node);
  return out;
}

const YES_NO = [{ label: 'yes', value: 'true' }, { label: 'no', value: 'false' }];

/** The visitor values a rule can use (scripts/visitor/visitor.js registry), as rule fields. */
export function visitorFields() {
  return VISITOR_FIELDS.map((f) => ({
    key: `visitor:${f.name}`,
    name: `${VISITOR_PREFIX}${f.name}`,
    label: f.label,
    kind: 'visitor',
    multi: false,
    options: (f.type === 'boolean' && YES_NO) || (f.values ? f.values.map(([value, label]) => ({ label, value })) : null),
    source: '',
    type: f.type,
    min: f.min,
    max: f.max,
    group: 'visitor',
  }));
}

/**
 * The fields of `node`'s form that a rule can test, with what the value picker needs:
 * { key, name, label, kind, multi, options: [{label, value}] | null, source }.
 * `source` is a datasource URL when the options come from a shared sheet (load them async).
 */
export function ruleFields(tree, node) {
  const form = formOf(tree, node);
  if (!form) return [];
  const seen = new Set();
  return descendants(form)
    .filter((n) => n.type === 'field' && n !== node && dataName(n))
    .filter((n) => {
      const k = dataName(n);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((n) => {
      const { row, kind } = n;
      const isStatic = !text(row.Source) || /^static$/i.test(row.Source);
      const hasOptions = kind === 'form-options' || kind === 'form-dropdown';
      return {
        key: n.key,
        name: dataName(n),
        label: text(row[labelCol(kind)]) || dataName(n),
        kind,
        multi: kind === 'form-options' && /checkbox/i.test(row.Type),
        options: hasOptions && isStatic ? parseOptions(row.Options) : null,
        source: kind === 'form-dropdown' && /^datasource$/i.test(row.Source) ? text(row.Datasource) : '',
        type: kind === 'form-text' && /^number$/i.test(text(row.Constraint)) ? 'number' : 'text',
        group: 'form',
      };
    })
    .concat(visitorFields());
}

/** Operators that make sense for a field (a trailing space = "empty" / "not empty"). */
export function operatorsFor(field) {
  if (field?.multi) {
    return [['=', 'includes'], ['!=', "doesn't include"], ['= ', 'has nothing ticked'], ['!= ', 'has something ticked']];
  }
  if (field?.type === 'boolean') return [['=', 'is'], ['!=', 'is not']];
  if (field?.type === 'number') {
    const empty = field.group === 'visitor' ? [] : [['= ', 'is empty'], ['!= ', 'is not empty']];
    return [['=', 'is'], ['!=', 'is not'], ['>=', 'is at least'], ['>', 'is more than'], ['<=', 'is at most'], ['<', 'is less than'], ...empty];
  }
  if (field?.group === 'visitor') return [['=', 'is'], ['!=', 'is not']];
  return [['=', 'is'], ['!=', 'is not'], ['= ', 'is empty'], ['!= ', 'is not empty']];
}

/** "is an active member" → "is not an active member" (visitor yes / no values, in words). */
function negate(label) {
  if (/^is /i.test(label)) return label.replace(/^is /i, 'is not ');
  if (/^has /i.test(label)) return label.replace(/^has /i, "doesn't have ");
  return `not ${label}`;
}

const NUMBER_WORDS = {
  '>=': (n) => `is ${n} or more`,
  '>': (n) => `is more than ${n}`,
  '<=': (n) => `is ${n} or less`,
  '<': (n) => `is less than ${n}`,
};

/** One clause in words: "Role is Head coach", "visitor is a member", "Age is 18 or more". */
function clauseWords(clause, f) {
  const {
    field, op, value, not,
  } = clause;
  const label = f ? f.label : field;
  const opt = f?.options?.find((o) => o.value === value);
  const shown = opt ? opt.label : value;
  let words;
  if (f?.type === 'boolean' && /^(true|false)$/i.test(value) && (op === '=' || op === '!=')) {
    const yes = (value.toLowerCase() === 'true') === (op === '=');
    if (f.group === 'visitor') {
      const phrase = label.charAt(0).toLowerCase() + label.slice(1); // "is an active member"
      words = `visitor ${yes ? phrase : negate(phrase)}`;
    } else words = `${label} is ${yes ? 'yes' : 'no'}`;
  } else if (NUMBER_OPS.includes(op)) {
    words = `${label} ${NUMBER_WORDS[op](value)}`;
  } else if (!value) {
    if (f?.multi) words = `${label} ${op === '=' ? 'has nothing ticked' : 'has something ticked'}`;
    else words = `${label} ${op === '=' ? 'is empty' : 'is not empty'}`;
  } else if (f?.multi) words = `${label} ${op === '=' ? 'includes' : "doesn't include"} ${shown}`;
  else words = `${label} ${op === '=' ? 'is' : 'is not'} ${shown}`;
  return not ? `not (${words})` : words;
}

/** "Role is Head coach or visitor is an active member" (labels where known, codes otherwise). */
export function summarise(rule, fields) {
  const byName = new Map(fields.map((f) => [f.name, f]));
  const parts = rule.clauses.map((c) => clauseWords(c, byName.get(c.field)));
  rule.unreadable.forEach((l) => parts.push(`"${l}"`));
  return parts.join(rule.match === 'any' ? ' or ' : ' and ');
}

/** The visitor values a rule (or a whole form) reads: ['visitor.isMember', …]. */
export function visitorNamesIn(rule) {
  return [...new Set(rule.clauses.map((c) => c.field).filter(isVisitorName))];
}

/** Does this rule depend ONLY on visitor values (so it can be worked out before drawing)? */
export const visitorOnly = (rule) => rule.clauses.length > 0
  && rule.unreadable.length === 0 && rule.clauses.every((c) => isVisitorName(c.field));

/* ------------------------------------------------------------------------------------ */
/* keeping rules valid when fields change                                               */
/* ------------------------------------------------------------------------------------ */

/** Nodes (fields, sections, buttons) of a form, the form itself excluded. */
const ruleOwners = (form) => descendants(form).filter((n) => n.row);

/** Nodes in `form` whose rule uses field `name` (and `value`, if given). */
export function dependents(tree, form, name, value) {
  if (!form || !name) return [];
  return ruleOwners(form).filter((n) => parseRule(n.row).clauses
    .some((c) => c.field === name && (value === undefined || c.value === value)));
}

function rewrite(nodes, fn) {
  let changed = 0;
  nodes.forEach((n) => {
    const rule = parseRule(n.row);
    const before = n.row.Conditions;
    rule.clauses = rule.clauses.map(fn).filter(Boolean);
    writeRule(n.row, rule);
    if (n.row.Conditions !== before) changed += 1;
  });
  return changed;
}

/** A field's data name changed: point its rules at the new name. Returns rules updated. */
export function renameField(tree, form, oldName, newName) {
  if (!oldName || !newName || oldName === newName) return 0;
  const rename = (c) => (c.field === oldName ? { ...c, field: newName } : c);
  return rewrite(dependents(tree, form, oldName), rename);
}

/** An option's saved value changed: update the rules that test it. */
export function renameValue(tree, form, name, oldValue, newValue) {
  if (!name || !oldValue || oldValue === newValue) return 0;
  return rewrite(
    dependents(tree, form, name, oldValue),
    (c) => (c.field === name && c.value === oldValue ? { ...c, value: newValue } : c),
  );
}

/** Drop the conditions that use a field (or one of its values). */
export function removeReferences(tree, form, name, value) {
  return rewrite(
    dependents(tree, form, name, value),
    (c) => (c.field === name && (value === undefined || c.value === value) ? null : c),
  );
}

/* ------------------------------------------------------------------------------------ */
/* checker                                                                              */
/* ------------------------------------------------------------------------------------ */

const sameValue = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

const PAYLOAD_CELLS = ['Additional Payload Mapping', 'Post Body Map', 'Submit Data Path', 'Submit Data Name', 'Carry Answers'];

/**
 * Visitor values are never sent: a field can't be saved as visitor.*, and no payload setting may
 * read or write one. (The block enforces this too; the check explains it to the author.)
 */
export function visitorLeaks(form, all = descendants(form)) {
  const problems = [];
  all.filter((n) => n.type === 'field' && isVisitorName(dataName(n))).forEach((n) => problems.push({
    key: n.key, level: 'error', message: `"${dataName(n)}" can't be a data name: visitor values are never saved or sent. Rename it.`,
  }));
  [form, ...all.filter((n) => n.kind === 'form-container')].forEach((n) => {
    PAYLOAD_CELLS.forEach((col) => {
      if (/(^|[\s=:,>-])visitor\./m.test(String(n.row?.[col] ?? ''))) {
        problems.push({ key: n.key, level: 'error', message: `"${col}" uses a visitor value: visitor values are never sent, so it is ignored.` });
      }
    });
  });
  return problems;
}

// links the site's own pop-ups already answer (scripts/wizard-links.js, WIZARD_FORMS in
// scripts/membership.js): #join, #join-<package>, #quiz, #onboarding, #schoolProviderType
const RESERVED_LINK = /^(join|quiz|onboarding|schoolProviderType)(-[a-z-]+)?$/;

const isWizardRow = (row) => /^wizard$/i.test(text(row?.Display));
const isResultRow = (row) => /^result$/i.test(text(row?.['Step Type']));

/**
 * Wizard problems: no steps, an empty step, a button inside a step (it belongs in the wizard
 * itself, where it shows on the last step), a closing screen that isn't last, a stray Step Type.
 */
export function wizardProblems(tree) {
  const problems = [];
  tree.nodes.forEach((n) => {
    if (n.kind !== 'form-container' || !n.row) return;
    const parent = tree.nodes.get(keyOf('form-container', n.parentId));
    if (isResultRow(n.row) && !isWizardRow(parent?.row)) {
      problems.push({ key: n.key, level: 'warn', message: 'Marked as a closing screen, but it is not inside a wizard: it shows as a normal section.' });
    }
    if (!isWizardRow(n.row)) return;
    // sections and sub-forms inside a wizard are its steps
    const steps = (n.children || []).filter((c) => (c.kind === 'form-container' || c.kind === 'form-include') && c.type !== 'broken');
    const counted = steps.filter((c) => !isResultRow(c.row));
    if (!counted.length) {
      problems.push({ key: n.key, level: 'error', message: 'This wizard has no steps: add sections inside it (+ Add → Step).' });
      return;
    }
    if (counted.length === 1) problems.push({ key: n.key, level: 'warn', message: 'This wizard has only one step.' });
    const lastStep = steps.indexOf(counted[counted.length - 1]);
    steps.forEach((c, i) => {
      if (isResultRow(c.row) && i < lastStep) {
        problems.push({ key: c.key, level: 'warn', message: 'A closing screen should come after the last step.' });
      }
      const inside = descendants(c);
      if (c.kind === 'form-container' && !isResultRow(c.row) && !inside.some((d) => d.type === 'field' && d.kind !== 'form-button')) {
        problems.push({ key: c.key, level: 'warn', message: 'This step has no fields yet.' });
      }
      inside.filter((d) => d.kind === 'form-button').forEach((d) => problems.push({
        key: d.key, level: 'warn', message: 'Buttons go in the wizard itself (after the steps), where they show on the last step. Inside a step it shows only on that step.',
      }));
    });
    if (!(n.children || []).some((c) => c.kind === 'form-button') && !descendants(n).some((d) => d.kind === 'form-button')) {
      problems.push({ key: n.key, level: 'warn', message: 'This wizard has no button to save at the end: add one inside the wizard, after the steps.' });
    }
  });
  return problems;
}

const hasApi = (form) => /^api$/i.test(text(form?.row?.['Get data from']));

/**
 * Problems a rule can't recover from, per node: [{ key, level: 'error'|'warn', message }].
 * `optionsFor(name)` may return options loaded from datasources (else they're not checked).
 */
export function checkRules(tree, { optionsFor = () => null, apis = null } = {}) {
  const problems = [];
  tree.forms.forEach((form) => {
    const all = descendants(form);
    const hasIncludes = all.some((n) => n.kind === 'form-include');
    const fields = ruleFields(tree, form);
    const byName = new Map(fields.map((f) => [f.name, f]));
    // duplicate data names make rules (and saving) ambiguous
    const names = new Map();
    all.filter((n) => n.type === 'field' && dataName(n)).forEach((n) => {
      names.set(dataName(n), [...(names.get(dataName(n)) || []), n]);
    });
    names.forEach((list, name) => {
      if (list.length > 1) {
        list.forEach((n) => problems.push({
          key: n.key, level: 'warn', message: `${list.length} fields are saved as "${name}": rules and saving can't tell them apart.`,
        }));
      }
    });
    // buttons with their own action (Action API / Sends)
    all.filter((n) => n.kind === 'form-button' && n.row).forEach((n) => {
      const r = n.row;
      const api = text(r['Action API']);
      const sends = text(r['Action Sends']).toLowerCase();
      if (api && !text(r['Action Endpoint'])) {
        problems.push({ key: n.key, level: 'error', message: 'This button triggers its own API but has no endpoint.' });
      } else if (text(r['Action Endpoint']) && !/^(\/|https:\/\/)/.test(text(r['Action Endpoint']))) {
        problems.push({ key: n.key, level: 'error', message: `Endpoint "${text(r['Action Endpoint'])}" must start with / (or https://).` });
      }
      if (api && api !== 'custom' && Array.isArray(apis) && !apis.some((a) => a.id === api)) {
        problems.push({ key: n.key, level: 'warn', message: `"${api}" is not in the apis tab of the site settings sheet: the button uses its own method and endpoint.` });
      }
      if (sends && !['section', 'fields'].includes(sends)) {
        problems.push({ key: n.key, level: 'error', message: `Sends "${sends}" is not known: use section or fields (blank = the whole form).` });
      }
      if (sends === 'fields') {
        const picked = text(r['Action Fields']).split(/[\s,]+/).filter(Boolean);
        if (!picked.length) problems.push({ key: n.key, level: 'error', message: 'This button sends "only the fields I pick", but no fields are picked.' });
        picked.filter((f) => !names.has(f)).forEach((f) => problems.push({ key: n.key, level: hasIncludes ? 'warn' : 'error', message: `This button sends "${f}", but no field in this form is saved as "${f}".` }));
      }
    });
    all.filter((n) => n.row).forEach((n) => {
      const rule = parseRule(n.row);
      rule.unreadable.forEach((l) => problems.push({ key: n.key, level: 'error', message: `This condition can't be read: "${l}". Use field = value, field != value, field >= number, or not …` }));
      rule.clauses.forEach(({ field, op, value }) => {
        const f = byName.get(field);
        if (!f) {
          if (isVisitorName(field)) {
            problems.push({ key: n.key, level: 'error', message: `"${field}" is not a visitor value. Pick one from the Visitor group.` });
            return;
          }
          if (hasIncludes) {
            problems.push({ key: n.key, level: 'warn', message: `"${field}" is not a field in this form: it must come from a sub-form or the pre-fill data.` });
            return;
          }
          problems.push(hasApi(form) || /^previous$/i.test(text(form.row?.['Get data from']))
            ? { key: n.key, level: 'warn', message: `"${field}" is not a field in this form, so it must come from the pre-fill data.` }
            : { key: n.key, level: 'error', message: `No field in this form is saved as "${field}".` });
          return;
        }
        if (NUMBER_OPS.includes(op)) {
          if (!/^-?\d+(\.\d+)?$/.test(value)) {
            problems.push({ key: n.key, level: 'error', message: `"${f.label}" ${op} "${value}": a number comparison needs a number.` });
            return;
          }
          if (f.type !== 'number') {
            problems.push(f.group === 'visitor'
              ? { key: n.key, level: 'error', message: `"${f.label}" is not a number, so ${op} never matches.` }
              : { key: n.key, level: 'warn', message: `"${f.label}" is not a Number field: ${op} only matches when the visitor types a number.` });
          }
          return;
        }
        if (f.group === 'visitor') {
          if (f.type === 'number' && value && !/^-?\d+(\.\d+)?$/.test(value)) {
            problems.push({ key: n.key, level: 'error', message: `"${f.label}" is a number: "${value}" never matches.` });
          } else if (f.options && !f.options.some((o) => sameValue(o.value, value))) {
            problems.push({
              key: n.key,
              level: 'error',
              message: f.type === 'boolean'
                ? `"${f.label}" is yes / no: use true or false (got "${value}").`
                : `"${f.label}" is never "${value}". It can be: ${f.options.map((o) => o.value || '(empty)').join(', ')}.`,
            });
          }
          return;
        }
        if (f.key === n.key) {
          problems.push({ key: n.key, level: 'error', message: 'This field depends on itself, so it can never appear.' });
          return;
        }
        if (n.children && descendants(n).some((d) => d.key === f.key)) {
          problems.push({ key: n.key, level: 'error', message: `This section depends on "${f.label}", which is inside it: once hidden it can never come back.` });
        }
        const options = f.options || optionsFor(f.name);
        if (value && options && !options.some((o) => o.value === value)) {
          problems.push({ key: n.key, level: 'error', message: `"${f.label}" has no option saved as "${value}".` });
        }
      });
      // "leave out" can only be worked out up front when the rule reads visitor values only
      if (/^leave[\s-]*out$/i.test(text(n.row['When hidden for visitor']))) {
        if (!rule.clauses.length) {
          problems.push({ key: n.key, level: 'warn', message: '"Leave out" has no effect: there is no Show when rule.' });
        } else if (!visitorOnly(rule)) {
          problems.push({ key: n.key, level: 'warn', message: 'This rule also reads answers in the form, so it can\'t be worked out before the form is drawn: it is hidden instead of left out.' });
        }
      }
    });
    problems.push(...visitorLeaks(form, all));
  });
  problems.push(...wizardProblems(tree));
  // a pop-up with no button, no #link and no auto-open can never be opened
  tree.forms.forEach((form) => {
    const r = form.row || {};
    if (!/^pop-?up$/i.test(text(r['Open As']))) return;
    const link = text(r['Popup Link']).replace(/^#/, '');
    if (RESERVED_LINK.test(link)) {
      problems.push({ key: form.key, level: 'error', message: `#${link} already opens one of the site's own pop-ups (Join, quiz, onboarding): pick another name, e.g. my-${link}.` });
    }
    if (text(r['Popup Button Label']) === '-' && !text(r['Popup Link']) && !/^(true|yes|1)$/i.test(text(r['Open Automatically']))) {
      problems.push({ key: form.key, level: 'error', message: 'This pop-up has no button, no #link and doesn\'t open by itself, so visitors can never open it.' });
    }
  });
  return problems;
}

/** Every rule-bearing tab, for callers that need to scan rows directly. */
export const RULE_TABS = ['form-container', ...COMPONENT_TABS];
export const ruleRows = (wb) => RULE_TABS.flatMap((t) => rows(wb, t));
