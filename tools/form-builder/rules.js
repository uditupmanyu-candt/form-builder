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

const CLAUSE = /^([\w.[\]-]+)\s*(!=|=)\s*(.*)$/;
const isAny = (op) => /^(or|\|\|)$/i.test(text(op));

/* ------------------------------------------------------------------------------------ */
/* read / write                                                                         */
/* ------------------------------------------------------------------------------------ */

/** Cells → { clauses: [{ field, op, value }], match: 'all'|'any', unreadable: [lines] }. */
export function parseRule(row) {
  const clauses = [];
  const unreadable = [];
  String(row?.Conditions ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .forEach((line) => {
      const m = line.match(CLAUSE);
      if (m) clauses.push({ field: m[1], op: m[2], value: m[3].trim() });
      else unreadable.push(line);
    });
  return { clauses, unreadable, match: isAny(row?.['Logical Operator']) ? 'any' : 'all' };
}

const lineOf = ({ field, op, value }) => `${field} ${op} ${value}`.trimEnd() + (value ? '' : ' ');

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
      };
    });
}

/** Operators that make sense for a field. */
export function operatorsFor(field) {
  if (field?.multi) {
    return [['=', 'includes'], ['!=', "doesn't include"], ['= ', 'has nothing ticked'], ['!= ', 'has something ticked']];
  }
  return [['=', 'is'], ['!=', 'is not'], ['= ', 'is empty'], ['!= ', 'is not empty']];
}

/** "Role is Head coach or Role is Assistant coach" (labels where known, codes otherwise). */
export function summarise(rule, fields) {
  const byName = new Map(fields.map((f) => [f.name, f]));
  const parts = rule.clauses.map(({ field, op, value }) => {
    const f = byName.get(field);
    const label = f ? f.label : field;
    const opt = f?.options?.find((o) => o.value === value);
    const shown = opt ? opt.label : value;
    if (!value) {
      if (f?.multi) return `${label} ${op === '=' ? 'has nothing ticked' : 'has something ticked'}`;
      return `${label} ${op === '=' ? 'is empty' : 'is not empty'}`;
    }
    if (f?.multi) return `${label} ${op === '=' ? 'includes' : "doesn't include"} ${shown}`;
    return `${label} ${op === '=' ? 'is' : 'is not'} ${shown}`;
  });
  rule.unreadable.forEach((l) => parts.push(`"${l}"`));
  return parts.join(rule.match === 'any' ? ' or ' : ' and ');
}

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

const hasApi = (form) => /^api$/i.test(text(form?.row?.['Get data from']));

/**
 * Problems a rule can't recover from, per node: [{ key, level: 'error'|'warn', message }].
 * `optionsFor(name)` may return options loaded from datasources (else they're not checked).
 */
export function checkRules(tree, { optionsFor = () => null } = {}) {
  const problems = [];
  tree.forms.forEach((form) => {
    const all = descendants(form);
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
    all.filter((n) => n.row).forEach((n) => {
      const rule = parseRule(n.row);
      rule.unreadable.forEach((l) => problems.push({ key: n.key, level: 'error', message: `This condition can't be read: "${l}". Use field = value or field != value.` }));
      rule.clauses.forEach(({ field, value }) => {
        const f = byName.get(field);
        if (!f) {
          problems.push(hasApi(form)
            ? { key: n.key, level: 'warn', message: `"${field}" is not a field in this form, so it must come from the pre-fill data.` }
            : { key: n.key, level: 'error', message: `No field in this form is saved as "${field}".` });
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
    });
  });
  return problems;
}

/** Every rule-bearing tab, for callers that need to scan rows directly. */
export const RULE_TABS = ['form-container', ...COMPONENT_TABS];
export const ruleRows = (wb) => RULE_TABS.flatMap((t) => rows(wb, t));
