/* eslint-disable no-use-before-define -- open() and select() call each other */
/*
 * Form Builder — "Open a form": a picker like the AEM asset picker.
 *
 *   const path = await pickForm({ start, list, read, recent, locations });   // '/forms/x' | null
 *
 * Left: Recent and quick locations. Middle: breadcrumb, search (this folder), folders and
 * forms as cards (grid or list). Right: details of the selected form (title, brand, fields,
 * steps, sub-forms, visitor rules, last changed). Open / double-click opens it; "Open by path"
 * is always there as a fallback (and the only option outside Document Authoring).
 *
 * `list(folder)` → [{ path, ext, name, modified }] (folders have no ext), `read(path)` → the
 * sheet's JSON. Both are the builder's own client calls.
 */
import { normalisePath } from './da.js';
import { buildTree, rows, text } from './model.js';
import { visitorNamesIn, parseRule } from './rules.js';

function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([k, v]) => {
    if (v === undefined || v === null || v === false) return;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else if (['value', 'checked', 'disabled', 'hidden', 'type', 'id', 'name', 'htmlFor', 'placeholder', 'title'].includes(k)) node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  });
  kids.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false)
    .forEach((c) => node.append(c));
  return node;
}

let uid = 0;
const parentOf = (folder) => folder.replace(/\/[^/]*$/, '') || '/';
const when = (d) => (d instanceof Date && !Number.isNaN(d.valueOf())
  ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
const isFormSheet = (json) => Object.keys(json || {}).some((k) => k.replace(/[\s_]+/g, '-').toLowerCase() === 'form-container');

/** What the details pane shows about a form workbook. */
export function summariseForm(json) {
  if (!isFormSheet(json)) return null;
  const tree = buildTree(json);
  const form = tree.forms[0];
  const nodes = [...tree.nodes.values()];
  const wizard = nodes.find((n) => n.kind === 'form-container' && /^wizard$/i.test(text(n.row?.Display)));
  const steps = wizard ? (wizard.children || []).filter((c) => ['form-container', 'form-include'].includes(c.kind)
    && !/^result$/i.test(text(c.row?.['Step Type']))).length : 0;
  const visitor = [...new Set(nodes.filter((n) => n.row)
    .flatMap((n) => visitorNamesIn(parseRule(n.row))))];
  return {
    title: text(form?.row.Title) || text(form?.row['Aria Label']) || text(form?.id),
    brand: text(form?.row.Brand),
    fields: nodes.filter((n) => n.type === 'field' && !['form-button', 'form-include'].includes(n.kind)).length,
    sections: nodes.filter((n) => n.type === 'section').length,
    steps,
    includes: rows(json, 'form-include').filter((r) => text(r.ID)).length,
    visitor,
    saves: text(form?.row['Data Submission Endpoint']),
  };
}

export function pickForm({
  start = '/', list, read, recent = [], locations = [], title = 'Open a form', current = '',
}) {
  return new Promise((resolve) => {
    uid += 1;
    const ids = {
      title: `fpk-title-${uid}`, search: `fpk-search-${uid}`, path: `fpk-path-${uid}`, status: `fpk-status-${uid}`,
    };
    const canBrowse = typeof list === 'function';
    let cwd = normalisePath(start || '/');
    let items = [];
    let selected = '';
    let view = 'grid';
    const cache = new Map(); // path → summary | null (not a form) | Error
    const dialog = el('dialog', { class: 'fb-dialog fb-asset-picker', 'aria-labelledby': ids.title });
    let finished = false;
    const finish = (value) => {
      if (finished) return;
      finished = true;
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); finish(null); });

    const crumbs = el('nav', { class: 'fb-crumbs', 'aria-label': 'Folder path' });
    const search = el('input', {
      type: 'search', id: ids.search, placeholder: 'Search this folder', 'aria-describedby': ids.status,
    });
    const status = el('p', { class: 'fb-hint', id: ids.status, role: 'status' });
    const grid = el('ul', { class: 'fb-ap-items', 'data-view': view, 'aria-label': 'Folders and forms' });
    const details = el('aside', { class: 'fb-ap-details', 'aria-label': 'Selected form', 'aria-live': 'polite' });
    const openBtn = el('button', { type: 'button', class: 'fb-button fb-primary', disabled: true }, 'Open');
    const byPath = el('input', {
      type: 'text', id: ids.path, placeholder: '/forms/my-form', value: current,
    });
    const viewBtn = el('button', { type: 'button', class: 'fb-button', 'aria-pressed': 'false' }, 'List view');

    async function describe(path) {
      if (!cache.has(path)) {
        cache.set(path, read(path).then(summariseForm).catch((e) => e));
      }
      return cache.get(path);
    }

    async function drawDetails() {
      details.textContent = '';
      if (!selected) {
        details.append(el('p', { class: 'fb-hint' }, canBrowse ? 'Select a form to see its details.' : 'Type a form\'s path below, or pick a recent one.'));
        openBtn.disabled = true;
        return;
      }
      const mine = selected;
      details.append(el('p', { class: 'fb-hint' }, 'Loading…'));
      const info = await describe(selected);
      if (mine !== selected) return;
      details.textContent = '';
      if (info instanceof Error) {
        details.append(el('h3', {}, selected.split('/').pop()), el('p', { class: 'fb-problem fb-problem-error' }, info.message));
        openBtn.disabled = true;
        return;
      }
      if (!info) {
        details.append(el('h3', {}, `${selected.split('/').pop()}.json`), el('p', { class: 'fb-hint' }, 'This sheet is not a form (it has no form-container tab).'));
        openBtn.disabled = true;
        return;
      }
      const item = items.find((i) => i.path === selected);
      const facts = [
        ['Path', `${selected}.json`],
        ['Brand', info.brand || 'Site styles'],
        ['Fields', String(info.fields)],
        info.steps ? ['Wizard steps', String(info.steps)] : ['Sections', String(info.sections)],
        info.includes ? ['Sub-forms', String(info.includes)] : null,
        ['Visitor rules', info.visitor.length ? info.visitor.join(', ') : 'None'],
        ['Saves to', info.saves || 'Not connected'],
        item?.modified ? ['Last changed', when(item.modified)] : null,
      ].filter(Boolean);
      details.append(
        el('div', { class: 'fb-ap-thumb', 'aria-hidden': 'true' }, info.steps ? '⇢' : '☰'),
        el('h3', {}, info.title || selected.split('/').pop()),
        el('dl', { class: 'fb-ap-facts' }, facts.map(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
      );
      openBtn.disabled = false;
    }

    function select(path) {
      selected = path;
      byPath.value = path;
      grid.querySelectorAll('[aria-pressed]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.path === path)));
      drawDetails();
    }

    function drawItems() {
      grid.textContent = '';
      grid.dataset.view = view;
      const q = text(search.value).toLowerCase();
      const visible = items.filter((i) => !q || i.name.toLowerCase().includes(q));
      if (cwd !== '/' && !q) {
        grid.append(el('li', {}, el('button', {
          type: 'button', class: 'fb-ap-item fb-ap-up', onclick: () => open(parentOf(cwd)),
        }, el('span', { class: 'fb-ap-icon', 'aria-hidden': 'true' }, '↑'), el('span', { class: 'fb-ap-name' }, 'Up one folder'))));
      }
      visible.forEach((i) => {
        const folder = !i.ext;
        const card = el(
          'button',
          {
            type: 'button',
            class: `fb-ap-item${folder ? ' fb-ap-folder' : ''}`,
            'aria-pressed': folder ? null : String(i.path === selected),
            title: folder ? `Open folder ${i.name}` : `${i.name}.json`,
            onclick: () => (folder ? open(i.path) : select(i.path)),
            ondblclick: () => { if (!folder) finish(i.path); },
          },
          el('span', { class: 'fb-ap-icon', 'aria-hidden': 'true' }, folder ? '📁' : '📝'),
          el('span', { class: 'fb-ap-name' }, folder ? i.name : `${i.name}.json`),
          el('span', { class: 'fb-ap-meta' }, folder ? 'Folder' : when(i.modified) || 'Sheet'),
        );
        card.dataset.path = i.path;
        grid.append(el('li', {}, card));
      });
      const folders = visible.filter((i) => !i.ext).length;
      const sheets = visible.length - folders;
      status.textContent = `${cwd}: ${folders} ${folders === 1 ? 'folder' : 'folders'}, ${sheets} ${sheets === 1 ? 'sheet' : 'sheets'}${q ? ` matching "${q}"` : ''}.`;
    }

    let generation = 0;
    async function open(folder) {
      if (!canBrowse) return;
      cwd = normalisePath(folder);
      generation += 1;
      const mine = generation;
      search.value = '';
      crumbs.textContent = '';
      const parts = cwd.split('/').filter(Boolean);
      crumbs.append(el('button', { type: 'button', class: 'fb-link', onclick: () => open('/') }, 'Site root'));
      parts.forEach((p, i) => {
        const path = `/${parts.slice(0, i + 1).join('/')}`;
        crumbs.append(' / ', i === parts.length - 1
          ? el('strong', { 'aria-current': 'location' }, p)
          : el('button', { type: 'button', class: 'fb-link', onclick: () => open(path) }, p));
      });
      grid.textContent = '';
      status.textContent = 'Loading…';
      try {
        const all = await list(cwd);
        if (mine !== generation) return;
        items = all.filter((i) => i.name && !i.name.startsWith('.') && (!i.ext || i.ext === 'json'))
          // folders first, then sheets, each by name
          .sort((a, b) => (!b.ext - !a.ext)
            || a.name.localeCompare(b.name, undefined, { numeric: true }));
      } catch (e) {
        if (mine !== generation) return;
        items = [];
        status.textContent = e.message;
        return;
      }
      drawItems();
    }

    search.addEventListener('input', drawItems);
    viewBtn.addEventListener('click', () => {
      view = view === 'grid' ? 'list' : 'grid';
      viewBtn.setAttribute('aria-pressed', String(view === 'list'));
      viewBtn.textContent = view === 'grid' ? 'List view' : 'Grid view';
      drawItems();
    });
    openBtn.addEventListener('click', () => { if (selected) finish(selected); });
    const pathForm = el('form', {
      class: 'fb-ap-path',
      onsubmit: (e) => {
        e.preventDefault();
        if (text(byPath.value)) finish(normalisePath(byPath.value));
      },
    }, el('label', { htmlFor: ids.path }, 'Open by path'), byPath, el('button', { type: 'submit', class: 'fb-button' }, 'Go'));

    const sideList = (heading, entries, action) => (entries.length ? el(
      'div',
      { class: 'fb-ap-group' },
      el('h3', {}, heading),
      el('ul', {}, entries.map(([label, value]) => el('li', {}, el('button', {
        type: 'button', class: 'fb-link', title: value, onclick: () => action(value),
      }, label)))),
    ) : null);
    const sidebar = el(
      'nav',
      { class: 'fb-ap-side', 'aria-label': 'Recent and locations' },
      canBrowse ? sideList('Locations', locations, (f) => open(f)) : null,
      sideList('Recent', recent.map((p) => [p.split('/').pop(), p]), (p) => { if (canBrowse) open(parentOf(p)).then(() => select(p)); else finish(p); }),
    );

    dialog.append(
      el('h2', { id: ids.title }, title),
      el(
        'div',
        { class: 'fb-ap-body' },
        sidebar,
        el(
          'section',
          { class: 'fb-ap-main', 'aria-label': 'Browse' },
          canBrowse ? el('div', { class: 'fb-ap-bar' }, crumbs, el('label', { htmlFor: ids.search, class: 'fb-visually-hidden' }, 'Search this folder'), search, viewBtn) : null,
          canBrowse ? grid : el('p', { class: 'fb-hint' }, 'Browsing works when the builder is opened from Document Authoring. You can still open a form by its path.'),
          status,
        ),
        details,
      ),
      el('div', { class: 'fb-ap-foot' }, pathForm, el('span', { class: 'fb-spacer' }), el('button', { type: 'button', class: 'fb-button', onclick: () => finish(null) }, 'Cancel'), openBtn),
    );
    document.body.append(dialog);
    dialog.showModal();
    drawDetails();
    if (canBrowse) {
      open(cwd).then(() => {
        if (current && items.some((i) => i.path === current)) select(current);
        search.focus();
      });
    } else byPath.focus();
  });
}
