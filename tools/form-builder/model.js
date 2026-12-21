/*
 * Form Builder — workbook model.
 *
 * The workbook (the DA multi-sheet JSON the form-container block reads) stays the single
 * source of truth: every edit mutates its rows in place, and saving writes the same object
 * back. Untouched cells, unknown columns and unknown tabs survive a round trip unchanged.
 * The outline tree is derived from the workbook on every render, the same way the block
 * assembles the form (containers + component tabs placed in `order` sequence).
 *
 * No DOM code here, so it can be unit-tested in Node.
 */

export const COMPONENT_TABS = [
  'form-text', 'form-dropdown', 'form-options', 'form-date', 'form-lookup', 'form-consent', 'form-file',
  'form-hidden', 'form-button', 'form-include',
];
export const TABS = ['form-container', ...COMPONENT_TABS, 'order'];
export const ORDER_COLUMNS = ['Container', 'Component', 'ID', 'Desktop Cols', 'Tablet Cols', 'Mobile Cols'];
export const BREAKPOINTS = [
  {
    key: 'Desktop', span: 'Desktop Cols', offset: 'Desktop Offset', grid: 'Desktop Grid Columns',
  },
  {
    key: 'Tablet', span: 'Tablet Cols', offset: 'Tablet Offset', grid: 'Tablet Grid Columns',
  },
  {
    key: 'Mobile', span: 'Mobile Cols', offset: 'Mobile Offset', grid: 'Mobile Grid Columns',
  },
];

export const text = (v) => String(v ?? '').trim();
/** A row with no values (kept in an otherwise empty tab so the raw sheet shows its headings). */
export const isBlankRow = (r) => Object.values(r || {}).every((v) => !text(v));
/** Same normalisation the block uses for tab names and `order` Component values. */
export const kindOf = (v) => text(v).replace(/[\s_]+/g, '-').toLowerCase();
/** `form-text` → `form text` (how the `order` tab names a component). */
export const componentLabel = (kind) => kind.replace(/-/g, ' ');

const clone = (o) => JSON.parse(JSON.stringify(o));

/** The tab key in the workbook for a normalised name (tabs may be authored as "Form Text"). */
export function tabKey(wb, name) {
  return Object.keys(wb || {}).find((k) => !k.startsWith(':') && kindOf(k) === name);
}

export function rows(wb, name) {
  const key = tabKey(wb, name);
  return key && Array.isArray(wb[key]?.data) ? wb[key].data : [];
}

/** Make sure a tab exists (new tabs are added to :names so DA shows them). */
export function ensureTab(wb, name, columns) {
  let key = tabKey(wb, name);
  if (!key) {
    key = name;
    wb[key] = {
      total: 0, offset: 0, limit: 0, data: [], ':colWidths': [],
    };
    if (Array.isArray(wb[':names']) && !wb[':names'].includes(key)) wb[':names'].push(key);
    if (columns) wb[key].columns = columns; // temporary hint, removed by serialize()
  }
  return wb[key];
}

/** Columns of a tab, in sheet order: from its rows, else from the schema defaults. */
export function columnsOf(wb, name, fallback = []) {
  const data = rows(wb, name);
  const cols = [];
  data.forEach((r) => Object.keys(r).forEach((k) => { if (!cols.includes(k)) cols.push(k); }));
  const hint = wb[tabKey(wb, name)]?.columns || [];
  [...hint, ...fallback].forEach((k) => { if (!cols.includes(k)) cols.push(k); });
  return cols;
}

/** A new row with every column of the tab present (DA sheets are rectangular). */
function newRow(wb, name, fallbackCols, values) {
  const tab = ensureTab(wb, name, fallbackCols);
  // a real row replaces the blank placeholder an empty tab is saved with
  for (let i = tab.data.length - 1; i >= 0; i -= 1) {
    if (isBlankRow(tab.data[i])) tab.data.splice(i, 1);
  }
  const cols = columnsOf(wb, name, fallbackCols);
  Object.keys(values).forEach((k) => {
    if (!cols.includes(k)) {
      cols.push(k);
      tab.data.forEach((r) => { r[k] = ''; }); // keep the tab rectangular
    }
  });
  const row = Object.fromEntries(cols.map((c) => [c, '']));
  Object.entries(values).forEach(([k, v]) => { row[k] = String(v ?? ''); });
  return row;
}

/* ------------------------------------------------------------------------------------ */
/* identifiers                                                                          */
/* ------------------------------------------------------------------------------------ */

export const slugify = (s) => text(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '') || 'item';

/** `First name` → `firstName` (the default "saved as" name for a new field). */
export const camelCase = (s) => slugify(s).split('-')
  .map((w, i) => (i ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join('');

function allIds(wb, name) {
  return new Set(rows(wb, name).map((r) => text(r.ID)).filter(Boolean));
}

export function uniqueId(wb, name, base) {
  const used = allIds(wb, name);
  const root = slugify(base);
  let id = root;
  for (let n = 2; used.has(id); n += 1) id = `${root}-${n}`;
  return id;
}

/** Selection key: stable across renders and undo (tab + ID). */
export const keyOf = (kind, id) => `${kind}:${id}`;

/* ------------------------------------------------------------------------------------ */
/* tree                                                                                 */
/* ------------------------------------------------------------------------------------ */

/**
 * Derive the outline from the workbook, mirroring form-container.js:
 * - top-level forms = containers without a (known) Parent
 * - children = `order` rows for that container, in sheet order
 * - sections never listed in `order` are appended to their parent (implicit)
 * Problems (unknown IDs, unknown components, orphan rows) are kept as `broken` nodes so
 * nothing is silently dropped.
 */
export function buildTree(wb) {
  const containers = rows(wb, 'form-container').filter((r) => text(r.ID));
  const byId = new Map(containers.map((r) => [text(r.ID), r]));
  const defs = Object.fromEntries(COMPONENT_TABS.map((k) => [k, new Map(
    rows(wb, k).filter((r) => text(r.ID)).map((r) => [text(r.ID), r]),
  )]));
  const order = rows(wb, 'order');
  const nodes = new Map();
  const placed = new Set();
  const orphans = [];
  // sections the order tab places somewhere: never treat these as "unplaced"
  const ordered = new Set(order
    .filter((o) => kindOf(o.Component) === 'form-container' && byId.has(text(o.ID)) && byId.has(text(o.Container)))
    .map((o) => text(o.ID)));

  const sectionNode = (row, orderRow, parentId) => {
    const node = {
      key: keyOf('form-container', text(row.ID)),
      type: parentId ? 'section' : 'form',
      kind: 'form-container',
      id: text(row.ID),
      row,
      orderRow,
      parentId,
      children: [],
    };
    nodes.set(node.key, node);
    return node;
  };

  const fill = (node, trail) => {
    order.forEach((o) => {
      if (text(o.Container) !== node.id) return;
      const kind = kindOf(o.Component);
      const id = text(o.ID);
      let child;
      if (kind === 'form-container') {
        const row = byId.get(id);
        if (row && !trail.has(id) && !placed.has(id)) {
          placed.add(id);
          child = sectionNode(row, o, node.id);
          fill(child, new Set([...trail, id]));
        } else {
          child = {
            key: `broken:${order.indexOf(o)}`,
            type: 'broken',
            kind,
            id,
            orderRow: o,
            parentId: node.id,
            problem: row ? 'This section is placed twice or inside itself' : `No section with ID "${id}"`,
          };
        }
      } else if (COMPONENT_TABS.includes(kind)) {
        const row = defs[kind].get(id);
        child = row
          ? {
            key: keyOf(kind, id), type: 'field', kind, id, row, orderRow: o, parentId: node.id,
          }
          : {
            key: `broken:${order.indexOf(o)}`,
            type: 'broken',
            kind,
            id,
            orderRow: o,
            parentId: node.id,
            problem: `No ${componentLabel(kind)} with ID "${id}"`,
          };
      } else {
        child = {
          key: `broken:${order.indexOf(o)}`,
          type: 'broken',
          kind,
          id,
          orderRow: o,
          parentId: node.id,
          problem: `Unknown component "${text(o.Component)}"`,
        };
      }
      if (!nodes.has(child.key)) nodes.set(child.key, child);
      node.children.push(child);
    });
    // sections of this container that the order tab never places (the block appends them)
    containers.forEach((r) => {
      const id = text(r.ID);
      if (text(r.Parent) === node.id && !ordered.has(id) && !placed.has(id) && !trail.has(id)) {
        placed.add(id);
        const child = sectionNode(r, null, node.id);
        child.implicit = true;
        fill(child, new Set([...trail, id]));
        node.children.push(child);
      }
    });
  };

  const forms = containers
    .filter((r) => !text(r.Parent) || !byId.has(text(r.Parent)))
    .map((r) => {
      placed.add(text(r.ID));
      const node = sectionNode(r, null, '');
      fill(node, new Set([node.id]));
      return node;
    });

  order.forEach((o, i) => {
    if (!isBlankRow(o) && !byId.has(text(o.Container))) {
      orphans.push({
        key: `broken:${i}`,
        type: 'broken',
        kind: kindOf(o.Component),
        id: text(o.ID),
        orderRow: o,
        problem: `Placed in a container that doesn't exist ("${text(o.Container)}")`,
      });
    }
  });
  orphans.forEach((n) => nodes.set(n.key, n));
  return { forms, nodes, orphans };
}

/** Grid column count a container's children are laid out on, per breakpoint (default 12). */
export function gridColumns(wb, containerId) {
  const byId = new Map(rows(wb, 'form-container').map((r) => [text(r.ID), r]));
  const out = {};
  BREAKPOINTS.forEach(({ key, grid }) => {
    let node = byId.get(containerId);
    const seen = new Set();
    let n = NaN;
    while (node && !seen.has(node)) {
      seen.add(node);
      n = Number.parseInt(text(node[grid]), 10);
      if (n >= 1 && n <= 12) break;
      node = byId.get(text(node.Parent));
    }
    out[key] = n >= 1 && n <= 12 ? n : 12;
  });
  return out;
}

/** The DOM order the block renders a container's grid children in (for preview mapping). */
export function renderMap(tree) {
  const map = {};
  const walk = (node) => {
    map[node.id] = node.children.filter((c) => c.type !== 'broken').map((c) => c.key);
    node.children.forEach((c) => { if (c.children) walk(c); });
  };
  tree.forms.forEach(walk);
  return map;
}

/* ------------------------------------------------------------------------------------ */
/* edits (all mutate the workbook in place)                                              */
/* ------------------------------------------------------------------------------------ */

function orderTab(wb) {
  return ensureTab(wb, 'order', ORDER_COLUMNS);
}

/** Set a cell of an order row, adding the column to every row first (sheets are rectangular). */
function setOrderCell(wb, orderRow, col, value) {
  const tab = orderTab(wb);
  if (!tab.data.some((r) => col in r)) tab.data.forEach((r) => { r[col] = ''; });
  orderRow[col] = String(value ?? '');
}

function isInside(tree, maybeChildId, ancestorId) {
  let node = tree.nodes.get(keyOf('form-container', maybeChildId));
  while (node) {
    if (node.id === ancestorId) return true;
    node = tree.nodes.get(keyOf('form-container', node.parentId));
  }
  return false;
}

/** Index in `order` to insert at so the row lands at the end of a container's list. */
function endOf(order, containerId) {
  let at = -1;
  order.forEach((o, i) => { if (text(o.Container) === containerId) at = i; });
  return at === -1 ? order.length : at + 1;
}

/**
 * Move a node into `containerId`, before `beforeKey` (a sibling's key) or at the end.
 * Returns false when the move is impossible (a section into itself).
 */
export function moveNode(wb, key, containerId, beforeKey = null) {
  const tree = buildTree(wb);
  const node = tree.nodes.get(key);
  if (!node || node.type === 'form') return false;
  if (node.kind === 'form-container' && (node.id === containerId || isInside(tree, containerId, node.id))) return false;
  const order = orderTab(wb).data;
  let row = node.orderRow;
  if (row) order.splice(order.indexOf(row), 1);
  else {
    row = newRow(wb, 'order', ORDER_COLUMNS, {
      Component: componentLabel(node.kind), ID: node.id, 'Desktop Cols': 'full', 'Tablet Cols': 'full', 'Mobile Cols': 'full',
    });
  }
  row.Container = containerId;
  if (node.kind === 'form-container') node.row.Parent = containerId;
  const before = beforeKey ? tree.nodes.get(beforeKey)?.orderRow : null;
  const at = before && order.includes(before) ? order.indexOf(before) : endOf(order, containerId);
  order.splice(at, 0, row);
  return true;
}

/** Move a node one step up or down among its siblings. */
export function nudgeNode(wb, key, delta) {
  const tree = buildTree(wb);
  const node = tree.nodes.get(key);
  if (!node?.parentId) return false;
  const parent = tree.nodes.get(keyOf('form-container', node.parentId));
  const sibs = parent.children;
  const i = sibs.indexOf(node);
  const j = i + delta;
  if (j < 0 || j >= sibs.length) return false;
  const beforeKey = delta < 0 ? sibs[j].key : sibs[j + 1]?.key || null;
  return moveNode(wb, key, node.parentId, beforeKey);
}

/**
 * Add a component (or a section) after `afterKey` in `containerId`.
 * `kind` is a component tab or 'form-container'; `values` pre-fill the new row.
 * Returns the new node's key.
 */
export function addNode(wb, kind, containerId, values, {
  afterKey = null, columns = [], layout = {},
} = {}) {
  const tree = buildTree(wb);
  // the label column of the row's type: Label (text fields, lookups) or Title (the others)
  const labelCol = ['form-text', 'form-lookup', 'form-consent', 'form-file'].includes(kind) ? 'Label' : 'Title';
  const id = kind === 'form-container'
    ? uniqueId(wb, 'form-container', values.Title || 'section')
    : uniqueId(wb, kind, values[labelCol] || values['Element name'] || kind.replace('form-', ''));
  const row = newRow(wb, kind, columns, {
    ...values, ID: id, ...(kind === 'form-container' ? { Parent: containerId } : {}),
  });
  ensureTab(wb, kind).data.push(row);
  const order = orderTab(wb).data;
  const orderRow = newRow(wb, 'order', ORDER_COLUMNS, {
    Container: containerId,
    Component: componentLabel(kind),
    ID: id,
    'Desktop Cols': 'full',
    'Tablet Cols': 'full',
    'Mobile Cols': 'full',
    // optional starting widths (e.g. two names side by side): only the three Cols columns
    ...Object.fromEntries(['Desktop Cols', 'Tablet Cols', 'Mobile Cols']
      .filter((c) => text(layout[c])).map((c) => [c, text(layout[c])])),
  });
  const after = afterKey ? tree.nodes.get(afterKey) : null;
  const sameContainer = after?.orderRow && text(after.orderRow.Container) === containerId;
  const afterRow = sameContainer ? after.orderRow : null;
  const at = afterRow ? order.indexOf(afterRow) + 1 : endOf(order, containerId);
  order.splice(at, 0, orderRow);
  return keyOf(kind, id);
}

/** Add a new top-level form. */
export function addForm(wb, values, columns = []) {
  const id = uniqueId(wb, 'form-container', values.Title || 'form');
  ensureTab(wb, 'form-container', columns).data.push(newRow(wb, 'form-container', columns, { ...values, ID: id }));
  return keyOf('form-container', id);
}

/** Remove a node (a section takes its contents with it). Definition rows go only when unused. */
export function removeNode(wb, key) {
  const tree = buildTree(wb);
  const node = tree.nodes.get(key);
  if (!node) return false;
  const order = orderTab(wb).data;
  const drop = (n) => {
    (n.children || []).forEach(drop);
    if (n.orderRow && order.includes(n.orderRow)) order.splice(order.indexOf(n.orderRow), 1);
    if (n.type === 'broken') return;
    const tab = ensureTab(wb, n.kind).data;
    const stillUsed = order.some((o) => kindOf(o.Component) === n.kind && text(o.ID) === n.id);
    if (!stillUsed && tab.includes(n.row)) tab.splice(tab.indexOf(n.row), 1);
  };
  drop(node);
  return true;
}

/** Copy a field (or a whole section) right after itself. Returns the copy's key. */
export function duplicateNode(wb, key) {
  const tree = buildTree(wb);
  const node = tree.nodes.get(key);
  if (!node || node.type === 'broken' || node.type === 'form') return null;
  const copyInto = (n, containerId, afterKey) => {
    const values = clone(n.row);
    delete values.ID;
    const labelCol = n.kind === 'form-text' ? 'Label' : 'Title';
    if (n === node && text(values[labelCol])) values[labelCol] = `${values[labelCol]} (copy)`;
    const newKey = addNode(wb, n.kind, containerId, values, { afterKey });
    const added = buildTree(wb).nodes.get(newKey);
    if (n.orderRow) {
      BREAKPOINTS.forEach(({ span, offset }) => {
        added.orderRow[span] = n.orderRow[span];
        if (text(n.orderRow[offset])) setOrderCell(wb, added.orderRow, offset, n.orderRow[offset]);
      });
    }
    (n.children || []).filter((c) => c.type !== 'broken')
      .reduce((prev, c) => copyInto(c, added.id, prev), null);
    return newKey;
  };
  return copyInto(node, node.parentId, key);
}

/**
 * Workbook ready to save: totals refreshed, tab order preserved, builder hints removed.
 * `columns` ({ tab: [col, ...] }) gives an emptied tab one blank row, so the raw sheet in
 * Document Authoring still shows its column headings (the block ignores rows without an ID).
 */
export function serialize(wb, columns = {}) {
  const out = clone(wb);
  Object.keys(out).forEach((k) => {
    if (k.startsWith(':') || !Array.isArray(out[k]?.data)) return;
    const cols = out[k].columns || columns[kindOf(k)];
    if (!out[k].data.length && cols?.length) out[k].data = [Object.fromEntries(cols.map((c) => [c, '']))];
    delete out[k].columns;
    out[k].total = out[k].data.length;
    out[k].limit = out[k].data.length;
    out[k].offset = out[k].offset ?? 0;
  });
  return out;
}

/* ------------------------------------------------------------------------------------ */
/* layout (the AEM layout grid): width and empty columns before an item, per breakpoint   */
/* ------------------------------------------------------------------------------------ */

/** Small → large: a blank width uses the next smaller breakpoint's (as the block does). */
const SMALL_FIRST = [...BREAKPOINTS].reverse();

/**
 * The layout an item really gets on a breakpoint: { width (1..cols), full, offset, cols,
 * own: { width, offset } (what this breakpoint sets itself, '' = inherited) }.
 */
export function effectiveLayout(wb, node, key) {
  const cols = gridColumns(wb, node.parentId)[key] || 12;
  const row = node.orderRow || {};
  let width = 'full';
  let own = { width: '', offset: '' };
  SMALL_FIRST.some((bp) => {
    const w = text(row[bp.span]).toLowerCase();
    if (w === 'full') width = 'full';
    else if (Number.parseInt(w, 10) >= 1) width = Number.parseInt(w, 10);
    if (bp.key === key) own = { width: w, offset: text(row[bp.offset]) };
    return bp.key === key;
  });
  // width: blank = the smaller breakpoint's; space before: only where it is set
  const offset = Math.max(0, Number.parseInt(own.offset, 10) || 0);
  const start = Math.min(offset, cols - 1);
  const full = width === 'full';
  const w = full ? cols - start : Math.max(1, Math.min(width, cols - start));
  return {
    width: w, full, offset: start, cols, own,
  };
}

/**
 * Set an item's width and / or offset on one breakpoint. `width`: 1..cols, 'full' or '' (use
 * the smaller breakpoint's); `offset`: 0..cols-1 or '' (none). Keys left out are not changed.
 * Values are clamped to the container's grid. Returns false when the item has no order row.
 */
export function setLayout(wb, node, key, { width, offset } = {}) {
  const bp = BREAKPOINTS.find((b) => b.key === key);
  if (!bp || !node?.orderRow) return false;
  const cols = gridColumns(wb, node.parentId)[key] || 12;
  if (offset !== undefined) {
    const o = offset === '' ? '' : Math.max(0, Math.min(Number(offset) || 0, cols - 1));
    if (o !== '' || text(node.orderRow[bp.offset])) setOrderCell(wb, node.orderRow, bp.offset, o);
  }
  if (width !== undefined) {
    const start = effectiveLayout(wb, node, key).offset;
    let w = width;
    if (w !== '' && w !== 'full') w = Math.max(1, Math.min(Number(w) || 1, cols - start));
    if (w !== 'full' && w !== '' && w === cols && !start) w = 'full';
    node.orderRow[bp.span] = String(w);
  }
  return true;
}

/** Equality of two workbooks' content, ignoring key order and blank placeholder rows. */
export function sameContent(a, b) {
  const norm = (wb) => {
    const tabs = {};
    Object.keys(wb || {}).filter((k) => !k.startsWith(':') && Array.isArray(wb[k]?.data)).sort()
      .forEach((k) => {
        tabs[k] = wb[k].data.filter((r) => !isBlankRow(r))
          .map((r) => Object.keys(r).sort().map((c) => [c, String(r[c] ?? '')]));
      });
    return JSON.stringify(tabs);
  };
  return norm(a) === norm(b);
}

/** The top-level form rows (containers without a known Parent). */
export function formRows(wb) {
  const all = rows(wb, 'form-container').filter((r) => text(r.ID));
  const ids = new Set(all.map((r) => text(r.ID)));
  return all.filter((r) => !text(r.Parent) || !ids.has(text(r.Parent)));
}

/** The brand of a workbook: its first form's `Brand` cell ('' = no brand). */
export const brandOf = (wb) => text(formRows(wb)[0]?.Brand).toLowerCase();

export const themeOf = (wb) => text(formRows(wb)[0]?.Theme).toLowerCase();

/** Set a cell on every top-level form of a workbook (adds the column to every row if needed). */
function setFormCell(wb, col, value) {
  const forms = formRows(wb);
  if (!forms.length) return;
  rows(wb, 'form-container').forEach((r) => { if (!(col in r)) r[col] = ''; }); // rectangular
  forms.forEach((r) => { r[col] = text(value).toLowerCase(); });
}

/** Set the brand on every top-level form (and its theme: '' = the brand's first). */
export function setBrand(wb, brand, theme) {
  setFormCell(wb, 'Brand', brand);
  if (theme !== undefined) setFormCell(wb, 'Theme', theme);
}

/** Set the theme (of the brand already set) on every top-level form. */
export function setTheme(wb, theme) {
  setFormCell(wb, 'Theme', theme);
}

/**
 * A new workbook from a starter: the (first) form's ID and accessible name come from the form name,
 * and every reference to it (sections' Parent, order rows' Container) follows.
 */
export function fromStarter(starter, name) {
  const wb = clone(starter);
  const forms = rows(wb, 'form-container').filter((r) => text(r.ID) && !text(r.Parent));
  const first = forms[0];
  if (!first) return wb;
  const oldId = text(first.ID);
  const others = new Set(rows(wb, 'form-container').map((r) => text(r.ID)));
  others.delete(oldId);
  let id = slugify(name);
  for (let n = 2; others.has(id); n += 1) id = `${slugify(name)}-${n}`;
  first.ID = id;
  // the form name is the form's accessible name; the starter keeps its own visible heading
  if (text(name)) first['Aria Label'] = text(name);
  // new forms send back only their own fields (blank = everything loaded, for older forms)
  if (!text(first['Send back'])) {
    rows(wb, 'form-container').forEach((r) => { if (!('Send back' in r)) r['Send back'] = ''; });
    first['Send back'] = 'form fields';
  }
  rows(wb, 'form-container').forEach((r) => { if (text(r.Parent) === oldId) r.Parent = id; });
  rows(wb, 'order').forEach((o) => { if (text(o.Container) === oldId) o.Container = id; });
  return wb;
}
