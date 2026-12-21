/*
 * form-container sub-forms ("form include") — reuse one form, or one section of it, inside
 * another. Edits to the sub-form show up everywhere it is included.
 *
 * Workbook tab `form-include`, one row per include:
 *   ID ............... the include's ID (placed with an `order` row: Component = form include)
 *   Source ........... the sub-form's sheet, e.g. /forms/shared/address.json
 *   Section .......... optional: the ID of one section of the sub-form (default: the whole form)
 *   Title ............ optional: the heading shown (default: the sub-form's / section's title;
 *                      `-` = no heading)
 *   Without Buttons .. true: the sub-form's buttons are left out (used inside wizards)
 *   Conditions, Logical Operator, When hidden for visitor: like any section
 *
 * An include becomes a section (ID = the include's ID) holding the sub-form's content. Every
 * included ID is prefixed `<include id>--` so it never clashes, while DATA NAMES stay the same,
 * so answers save the same way. Sub-forms may include others (3 levels at most); a form that
 * includes itself (directly or through another) is skipped.
 *
 * Pure: no DOM, no fetch of its own (the caller passes `load`), so the builder's "Detach"
 * uses the same code to turn an include into an editable copy.
 */

const COMPONENT_TABS = ['form-text', 'form-dropdown', 'form-options', 'form-date', 'form-lookup',
  'form-consent', 'form-file', 'form-hidden', 'form-button'];
export const INCLUDE_TAB = 'form-include';
export const MAX_DEPTH = 3;
const text = (v) => String(v ?? '').trim();
const kindOf = (v) => text(v).replace(/[\s_]+/g, '-').toLowerCase();
const isTrue = (v) => ['true', 'yes', 'x', '1'].includes(text(v).toLowerCase());
const clone = (o) => JSON.parse(JSON.stringify(o));

function tabKey(wb, name) {
  return Object.keys(wb || {}).find((k) => !k.startsWith(':') && kindOf(k) === name);
}
function rowsOf(wb, name) {
  const key = tabKey(wb, name);
  return key && Array.isArray(wb[key]?.data) ? wb[key].data : [];
}
function ensureTab(wb, name) {
  let key = tabKey(wb, name);
  if (!key) {
    key = name;
    wb[key] = {
      total: 0, offset: 0, limit: 0, data: [], ':colWidths': [],
    };
    if (Array.isArray(wb[':names']) && !wb[':names'].includes(key)) wb[':names'].push(key);
  }
  return wb[key].data;
}

/** A sheet path → the same form whatever its spelling (/a/b, /a/b.json, https://…/a/b.json). */
export function sameForm(a, b) {
  const norm = (v) => {
    let p = text(v);
    try { p = new URL(p, 'https://x.invalid').pathname; } catch { /* keep */ }
    return p.replace(/\.json$/i, '').replace(/\/+$/, '').toLowerCase();
  };
  return !!text(a) && norm(a) === norm(b);
}

/** Section settings an include copies from the sub-form (never its endpoints or sign-in). */
const SECTION_COLUMNS = ['Title Level', 'Description', 'Display', 'Progress', 'Step Label', 'Back Label',
  'Next Label', 'Step Error Message', 'Hide Next Until Answered', 'Desktop Grid Columns',
  'Tablet Grid Columns', 'Mobile Grid Columns'];

/**
 * Put one sub-form's content in place of an include row (mutates `host`).
 * @param {object} host       the including workbook
 * @param {object} orderRow   the `order` row that places the include
 * @param {object} def        the include's `form-include` row
 * @param {object} sub        the sub-form workbook
 * @returns {boolean} false when the sub-form (or its section) has nothing to include
 */
export function inlineInclude(host, orderRow, def, sub) {
  const id = text(def.ID);
  const subContainers = rowsOf(sub, 'form-container').filter((r) => text(r.ID));
  const ids = new Set(subContainers.map((r) => text(r.ID)));
  const tops = subContainers.filter((r) => !text(r.Parent) || !ids.has(text(r.Parent)));
  const section = text(def.Section);
  const root = section ? subContainers.find((r) => text(r.ID) === section) : tops[0];
  if (!id || !root) return false;
  const prefix = (v) => `${id}--${text(v)}`;

  // the sections under the root, in any depth
  const inside = new Set([text(root.ID)]);
  for (let grew = true; grew;) {
    grew = false;
    subContainers.forEach((r) => {
      if (!inside.has(text(r.ID)) && inside.has(text(r.Parent))) {
        inside.add(text(r.ID));
        grew = true;
      }
    });
  }
  const mapContainer = (v) => (text(v) === text(root.ID) ? id : prefix(v));

  /* the include becomes a section: the sub-form's (or section's) look, the include's rules */
  const title = text(def.Title) === '-' ? '' : text(def.Title) || text(root.Title);
  const wrapper = {
    ID: id,
    Parent: text(orderRow.Container),
    Title: title,
    ...Object.fromEntries(SECTION_COLUMNS.map((c) => [c, root[c] ?? ''])),
    Conditions: def.Conditions ?? '',
    'Logical Operator': def['Logical Operator'] ?? '',
    'When hidden for visitor': def['When hidden for visitor'] ?? '',
  };
  // a whole form shown inside another sits one level down (h3 under the host's h2)
  if (!text(wrapper['Title Level']) || (!section && /^h2$/i.test(text(wrapper['Title Level'])))) wrapper['Title Level'] = 'h3';
  const containers = ensureTab(host, 'form-container');
  containers.push(wrapper);
  subContainers.filter((r) => inside.has(text(r.ID)) && r !== root).forEach((r) => {
    containers.push({ ...clone(r), ID: prefix(r.ID), Parent: mapContainer(r.Parent) });
  });

  /* components + their placement, in the sub-form's order */
  const dropButtons = isTrue(def['Without Buttons']);
  const placed = [];
  rowsOf(sub, 'order').forEach((o) => {
    if (!inside.has(text(o.Container))) return;
    const kind = kindOf(o.Component);
    if (dropButtons && kind === 'form-button') return;
    placed.push({ ...clone(o), Container: mapContainer(o.Container), ID: prefix(o.ID) });
    if (COMPONENT_TABS.includes(kind) || kind === INCLUDE_TAB) {
      const source = rowsOf(sub, kind).find((r) => text(r.ID) === text(o.ID));
      if (source) ensureTab(host, kind).push({ ...clone(source), ID: prefix(source.ID) });
    }
  });

  /* the include's own order row becomes a section placement; the sub-form's rows follow it */
  const order = ensureTab(host, 'order');
  orderRow.Component = 'form container';
  order.splice(order.indexOf(orderRow) + 1, 0, ...placed);
  const includes = ensureTab(host, INCLUDE_TAB);
  if (includes.includes(def)) includes.splice(includes.indexOf(def), 1);
  return true;
}

/**
 * Replace every include in a workbook with the sub-form's content (returns a new workbook).
 * @param {object} workbook
 * @param {object} o
 * @param {string} o.source   the workbook's own path (to skip a form that includes itself)
 * @param {(path: string) => Promise<object|null>} o.load  reads a sub-form workbook
 * @param {(message: string) => void} [o.warn]
 */
export async function expandIncludes(workbook, { source = '', load, warn = () => {} }) {
  const wb = clone(workbook);
  const trail = new Map(); // include id prefix → the chain of forms that led to it
  const cache = new Map();
  const read = (path) => {
    const key = text(path).replace(/\.json$/i, '');
    if (!cache.has(key)) cache.set(key, Promise.resolve(load(`${key}.json`)).catch(() => null));
    return cache.get(key);
  };
  for (let round = 0; round < MAX_DEPTH + 1; round += 1) {
    const order = rowsOf(wb, 'order');
    const pending = order.filter((o) => kindOf(o.Component) === INCLUDE_TAB);
    if (!pending.length) break;
    // eslint-disable-next-line no-await-in-loop
    await Promise.all(pending.map(async (o) => {
      const def = rowsOf(wb, INCLUDE_TAB).find((r) => text(r.ID) === text(o.ID));
      const drop = (why) => {
        warn(why);
        order.splice(order.indexOf(o), 1);
      };
      if (!def || !text(def.Source)) { drop(`Sub-form "${text(o.ID)}" has no Source.`); return; }
      // the chain of forms above this include: the longest include id that prefixes it
      const parent = [...trail.keys()].filter((p) => text(def.ID).startsWith(`${p}--`))
        .sort((a, b) => b.length - a.length)[0];
      const parentChain = parent ? trail.get(parent) : [source];
      if (parentChain.some((p) => sameForm(p, def.Source))) { drop(`Sub-form "${text(def.ID)}" includes a form that includes it (${text(def.Source)}): skipped.`); return; }
      if (round >= MAX_DEPTH) { drop(`Sub-form "${text(def.ID)}" is nested more than ${MAX_DEPTH} levels deep: skipped.`); return; }
      const sub = await read(def.Source);
      if (!sub) { drop(`Sub-form "${text(def.ID)}": ${text(def.Source)} could not be loaded.`); return; }
      trail.set(text(def.ID), [...parentChain, text(def.Source)]);
      if (!inlineInclude(wb, o, def, sub)) drop(`Sub-form "${text(def.ID)}": nothing to include from ${text(def.Source)}.`);
    }));
  }
  return wb;
}
