/*
 * Shared helpers for the form-container block and its component modules
 * (components/form-*.js). Nothing here renders UI on its own.
 *
 * Sheet cell formats (one entry per line):
 *   Options ............ `Label | Value`        (a line without `|` uses the text for both)
 *   Conditions ......... `element = value`, `!=`, `>=`, `<`, `not …` (see conditions.js);
 *                        joined by Logical Operator
 *   Prepopulated Map ... `pathFrom -> pathTo`
 *   Additional Payload Mapping / Post Body Map  `elementName = source:value`
 *                        (source: static | store | urlParam | hashUrlParam | date)
 *   Error Map .......... `errorCode = message`
 * Booleans: true / yes / x (anything else is false).
 */
import { loadCSS } from '../../scripts/aem.js';
import { msg } from './messages.js';

export const isTrue = (v) => ['true', 'yes', 'x', '1'].includes(String(v ?? '').trim().toLowerCase());
export const text = (v) => String(v ?? '').trim();
export const lines = (v) => String(v ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
export const isEmptyValue = (v) => v === undefined || v === null || v === ''
  || (Array.isArray(v) && !v.length);

export function getPath(obj, path) {
  if (!path) return undefined;
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function setPath(obj, path, value) {
  const keys = path.split('.');
  let node = obj;
  keys.slice(0, -1).forEach((k) => {
    if (typeof node[k] !== 'object' || node[k] === null) node[k] = {};
    node = node[k];
  });
  node[keys[keys.length - 1]] = value;
}

/** `Label | Value` lines → [{ label, value }]. */
export function parseOptions(cell) {
  return lines(cell).map((line) => {
    const at = line.lastIndexOf('|');
    if (at < 0) return { label: line, value: line };
    return { label: line.slice(0, at).trim(), value: line.slice(at + 1).trim() };
  });
}

/** `a -> b` lines → [{ from, to }]. */
export const parseArrowMap = (cell) => lines(cell)
  .map((l) => l.split('->').map((s) => s.trim()))
  .filter(([from, to]) => from && to)
  .map(([from, to]) => ({ from, to }));

/** `key = value` lines → [{ key, value }] (value may itself contain `=`). */
export const parseEqualsMap = (cell) => lines(cell).map((l) => {
  const at = l.indexOf('=');
  return at < 0 ? null : { key: l.slice(0, at).trim(), value: l.slice(at + 1).trim() };
}).filter((e) => e && e.key);

/** Value of a `source:value` mapping entry (Additional Payload Mapping / Post Body Map). */
export function resolveSource(spec, data) {
  const at = spec.indexOf(':');
  const source = at < 0 ? 'static' : spec.slice(0, at).trim();
  const value = at < 0 ? spec : spec.slice(at + 1).trim();
  switch (source) {
    case 'store':
    case 'response':
      return getPath(data, value);
    case 'urlParam':
      return new URLSearchParams(window.location.search).get(value);
    case 'hashUrlParam':
      return new URLSearchParams(window.location.hash.slice(1)).get(value);
    case 'date':
      return new Date().toISOString().slice(0, 10);
    case 'static':
    default:
      if (value === 'true' || value === 'false') return value === 'true';
      return value;
  }
}

/** Conditions cell + Logical Operator → predicate (the shared parser, see conditions.js). */
export { makeCondition, conditionNames } from './conditions.js';

/** Sheet text → nodes: blank line = new paragraph, [text](url) = link, **x** = bold. */
export function richText(value) {
  const frag = document.createDocumentFragment();
  String(value || '').split(/\n\s*\n/).forEach((para) => {
    if (!para.trim()) return;
    const p = document.createElement('p');
    para.split(/(\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*)/).forEach((part) => {
      const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      const bold = part.match(/^\*\*([^*]+)\*\*$/);
      const [, linkText, href] = link || [];
      // web, site, on-page (#wizard-start) and e-mail links only: never javascript: or data:
      if (link && /^(https?:\/\/|\/|#[\w-]+$|mailto:[^\s]+$)/.test(href)) {
        const a = document.createElement('a');
        a.href = href;
        a.textContent = linkText;
        if (/^https?:/.test(href)) {
          a.target = '_blank';
          a.rel = 'noopener';
        }
        p.append(a);
      } else if (bold) {
        const strong = document.createElement('strong');
        [, strong.textContent] = bold;
        p.append(strong);
      } else if (part) {
        p.append(part);
      }
    });
    frag.append(p);
  });
  return frag;
}

let uid = 0;
export function uniqueId(base) {
  uid += 1;
  return `fc-${String(base || 'field').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${uid}`;
}

export async function fetchJson(url, options) {
  try {
    const resp = await fetch(url, options);
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

/**
 * An author's Pattern cell → a RegExp that must match the WHOLE value, or null.
 * Accepts a bare expression (`[A-Z]{2}\d{4}`) or `/expression/i` (only the `i` flag). Built
 * with the RegExp constructor (no eval), Unicode mode first. An expression that can't be read
 * returns null and calls onProblem(reason): the field then skips its Pattern check.
 */
export function compilePattern(cell, onProblem = () => {}) {
  const raw = String(cell ?? '').trim();
  if (!raw) return null;
  const slashed = raw.match(/^\/(.+)\/([a-z]*)$/s);
  const body = slashed ? slashed[1] : raw;
  const flags = slashed ? slashed[2] : '';
  if (/[^i]/.test(flags)) {
    onProblem(`only the "i" flag is allowed, not "${flags}"`);
    return null;
  }
  const anchored = `^(?:${body.replace(/^\^/, '').replace(/(?<!\\)\$$/, '')})$`;
  let re = null;
  let reason = '';
  ['u', ''].some((extra) => {
    try {
      re = new RegExp(anchored, `${flags}${extra}`);
      return true;
    } catch (e) {
      reason = e.message;
      return false;
    }
  });
  if (!re) onProblem(reason);
  return re;
}

/** Rows of one tab of a multi-sheet workbook (accepts `form-text` or `form text`). */
export function sheetRows(json, name) {
  const key = Object.keys(json || {}).find((k) => k.replace(/[\s_]+/g, '-').toLowerCase() === name);
  if (key && Array.isArray(json[key]?.data)) return json[key].data;
  if (name === 'data' && Array.isArray(json?.data)) return json.data;
  return [];
}

/** Option lists from a sheet / API: accepts Label/Value, id/value, value/label, code/name. */
export function normaliseOptions(json) {
  const rows = Array.isArray(json) ? json : (json?.data || json?.items || json?.options || []);
  return rows.map((r) => {
    if (typeof r !== 'object') return { label: String(r), value: String(r) };
    if ('Value' in r || 'Label' in r) return { value: r.Value ?? r.Label, label: r.Label ?? r.Value };
    if ('id' in r) return { value: r.id, label: r.value ?? r.label ?? r.id };
    if ('code' in r) return { value: r.code, label: r.name ?? r.label ?? r.code };
    return { value: r.value, label: r.label ?? r.value };
  }).filter((o) => o.value !== undefined && o.value !== null && o.value !== '')
    .map((o) => ({ label: String(o.label), value: String(o.value) }));
}

/** Loads a component's stylesheet once (components/<name>.css). */
export function loadComponentCSS(name) {
  return loadCSS(`${window.hlx?.codeBasePath || ''}/blocks/form-container/components/${name}.css`);
}

/**
 * The common field frame every component uses: label (+ required star), optional
 * Help Message (info toggle), Description, error line. Returns the parts so a component
 * places its own control(s).
 */
export function fieldFrame({
  id, label, required, helpMessage, description, hideLabel, asGroup,
}) {
  const head = document.createElement(asGroup ? 'legend' : 'label');
  head.className = 'fc-label';
  if (!asGroup) head.htmlFor = id;
  head.textContent = label;
  if (hideLabel) head.classList.add('fc-visually-hidden');
  if (required) {
    const star = document.createElement('span');
    star.className = 'fc-required';
    star.setAttribute('aria-hidden', 'true');
    star.textContent = ' *';
    head.prepend(star);
  }
  const describedBy = [];
  let tip = null;
  let tipButton = null;
  if (helpMessage) {
    tip = document.createElement('p');
    tip.className = 'fc-help-message';
    tip.id = `${id}-help`;
    tip.hidden = true;
    tip.textContent = helpMessage;
    tipButton = document.createElement('button');
    tipButton.type = 'button';
    tipButton.className = 'fc-info';
    tipButton.setAttribute('aria-label', msg('more-info', { label }));
    tipButton.setAttribute('aria-expanded', 'false');
    tipButton.setAttribute('aria-controls', tip.id);
    tipButton.addEventListener('click', () => {
      tip.hidden = !tip.hidden;
      tipButton.setAttribute('aria-expanded', String(!tip.hidden));
    });
    describedBy.push(tip.id);
  }
  let desc = null;
  if (description) {
    desc = document.createElement('div');
    desc.className = 'fc-description';
    desc.id = `${id}-desc`;
    desc.append(richText(description));
    describedBy.push(desc.id);
  }
  const error = document.createElement('p');
  error.className = 'fc-error';
  error.id = `${id}-error`;
  // read with the field (aria-describedby) and announced when it appears (WCAG 3.3.1, 4.1.3)
  error.setAttribute('aria-live', 'polite');
  describedBy.push(error.id);
  const labelRow = document.createElement('div');
  labelRow.className = 'fc-label-row';
  if (asGroup) {
    if (tipButton) head.append(tipButton);
  } else {
    labelRow.append(head);
    if (tipButton) labelRow.append(tipButton);
  }
  const describe = (control) => {
    if (describedBy.length) control.setAttribute('aria-describedby', describedBy.join(' '));
    control.setAttribute('aria-errormessage', error.id);
  };
  return {
    head, labelRow: asGroup ? null : labelRow, tip, desc, error, describe,
  };
}

/** Keeps aria-invalid in step with the visible :user-invalid state. */
export function syncAria(control) {
  if (!control?.matches) return;
  if (control.matches(':user-invalid')) control.setAttribute('aria-invalid', 'true');
  else control.removeAttribute('aria-invalid');
}
