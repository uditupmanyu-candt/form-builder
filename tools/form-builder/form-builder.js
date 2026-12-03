/* eslint-disable no-use-before-define -- the render functions call each other */
/*
 * Form Builder — a visual editor for form-container workbooks (Document Authoring app).
 *
 * Open from Document Authoring: https://da.live/app/{org}/{site}/tools/form-builder
 * (add ?ref=<branch> to try a branch). Outside DA (e.g. localhost:3000/tools/form-builder.html)
 * it runs read-only against the local content, which is handy for development.
 *
 * Layout: outline (left) · live preview (centre) · type-aware settings (right).
 * Everything edits the workbook in place (see model.js) and Save writes the same sheet format
 * back, so the form-container block and the raw sheet keep working unchanged.
 */
import {
  ADD_MENU, TYPES, isOn,
} from './schema.js';
import {
  BREAKPOINTS, addNode, buildTree, columnsOf, camelCase, duplicateNode, fromStarter, gridColumns,
  keyOf, moveNode, nudgeNode, removeNode, renderMap, sameContent, serialize, text,
} from './model.js';
import {
  checkRules, dataName, dependents, descendants, formOf, operatorsFor, parseRule, removeReferences,
  renameField, renameValue, ruleFields, summarise, writeRule,
} from './rules.js';
import { normaliseOptions } from '../../blocks/form-container/form-utils.js';
import {
  FORMS_FOLDER, STARTERS, client, connect, fileName, isFormWorkbook, loadStarter,
  normalisePath, sheetDependencies,
} from './da.js';

const DEVICES = { Desktop: 1280, Tablet: 768, Mobile: 375 };
const RECENT_KEY = 'form-builder:recent';
const UNDO_LIMIT = 100;
const READ_ONLY = 'Read-only here: open the builder from Document Authoring to save.';

const state = {
  mode: 'local', // 'da' (inside Document Authoring: can save) | 'local' (read-only)
  org: '',
  repo: '',
  da: null, // Document Authoring client (see da.js)
  path: '', // e.g. /drafts/udit/demo-coach-application (no .json)
  isNew: false, // created in the builder and not saved yet: Save creates the sheet
  wb: null,
  saved: null, // the workbook as last loaded / saved (for "unsaved changes" + conflicts)
  tree: null,
  selected: '',
  undo: [],
  redo: [],
  typing: false,
  device: 'Desktop',
  showHidden: false,
  saving: false,
  problems: [], // rule checker results: [{ key, level, message }]
};

/* ------------------------------------------------------------------------------------ */
/* DOM helpers                                                                          */
/* ------------------------------------------------------------------------------------ */

const PROPS = ['value', 'checked', 'disabled', 'hidden', 'selected', 'draggable', 'open', 'type', 'title', 'placeholder', 'min', 'max', 'rows', 'htmlFor', 'id', 'name', 'tabIndex', 'required'];

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  Object.entries(props || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === false) return;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (PROPS.includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  });
  kids.flat(Infinity).forEach((c) => {
    if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  });
  return el;
}

let uid = 0;
const nextId = (p) => { uid += 1; return `${p}-${uid}`; };
const $ = (sel, root = document) => root.querySelector(sel);

/* ------------------------------------------------------------------------------------ */
/* connection + storage                                                                 */
/* ------------------------------------------------------------------------------------ */

async function connectDA() {
  const conn = await connect();
  if (!conn) return; // not inside Document Authoring: stay read-only
  Object.assign(state, {
    mode: 'da', org: conn.org, repo: conn.repo, da: client(conn),
  });
}

async function fetchSheet(path) {
  let json;
  if (state.mode === 'da') json = await state.da.getSheet(path);
  else {
    const resp = await fetch(`${path}.json`, { cache: 'no-store' });
    if (!resp.ok) throw new Error(resp.status === 404 ? 'No sheet at this path.' : `Could not load the sheet (${resp.status}).`);
    json = await resp.json();
  }
  if (!isFormWorkbook(json)) throw new Error('This sheet has no form-container tab, so it is not a form.');
  return json;
}

async function listFolder(folder) {
  if (state.mode !== 'da') return [];
  return (await state.da.list(folder)).filter((i) => i.ext === 'json');
}

const storageKey = (path) => `form-builder:backup:${state.org}/${state.repo}${path}`;
function readStore(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function writeStore(key, value) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* storage full or blocked: backups are best-effort */ }
}
const pageKey = (formPath) => `form-builder:page:${state.org}/${state.repo}${formPath}`;
/** The page that shows this form (from the Forms panel, or typed in the Preview dialog). */
function pageFor(formPath) {
  try { return localStorage.getItem(pageKey(formPath)) || ''; } catch { return ''; }
}
function setPageFor(formPath, page) {
  try {
    if (page) localStorage.setItem(pageKey(formPath), page);
    else localStorage.removeItem(pageKey(formPath));
  } catch { /* best-effort */ }
}

function remember(path) {
  const recent = readStore(RECENT_KEY, []).filter((p) => p !== path);
  writeStore(RECENT_KEY, [path, ...recent].slice(0, 8));
}

/* ------------------------------------------------------------------------------------ */
/* history + change tracking                                                            */
/* ------------------------------------------------------------------------------------ */

const isDirty = () => !!state.wb && !sameContent(state.wb, state.saved);

function snapshot() {
  state.undo.push(JSON.stringify(state.wb));
  if (state.undo.length > UNDO_LIMIT) state.undo.shift();
  state.redo = [];
}

let backupTimer;
let previewTimer;

function schedulePreview() {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(() => { sendRender(); }, 250);
}

/** Options of dropdowns that load from a shared sheet (fetched once, for rules + checks). */
const sourceOptions = new Map();
function loadSource(url) {
  if (!url || sourceOptions.has(url)) return;
  sourceOptions.set(url, null);
  fetch(url).then((r) => (r.ok ? r.json() : null)).then((json) => {
    sourceOptions.set(url, json ? normaliseOptions(json) : []);
    runChecks();
    renderOutline();
    renderSettings();
  }).catch(() => sourceOptions.set(url, []));
}

function runChecks() {
  if (!state.tree) { state.problems = []; return; }
  const sources = new Map();
  state.tree.nodes.forEach((n) => {
    if (n.kind === 'form-dropdown' && n.row && /^datasource$/i.test(n.row.Source)) {
      loadSource(text(n.row.Datasource));
      sources.set(dataName(n), text(n.row.Datasource));
    }
  });
  const optionsFor = (name) => sourceOptions.get(sources.get(name)) || null;
  state.problems = checkRules(state.tree, { optionsFor });
}
const problemsOf = (key) => state.problems.filter((p) => p.key === key);

/** The selected item's rule problems, at the top of the settings panel (kept live while typing). */
function renderNodeProblems() {
  const box = ui?.settings.querySelector('.fb-settings-problems');
  if (!box) return;
  box.textContent = '';
  problemsOf(state.selected).forEach((p) => box.append(h('p', { class: `fb-problem fb-problem-${p.level}` }, `⚠ ${p.message}`)));
}

function changed({ settings = false } = {}) {
  if (statusLine.tone === 'ok') Object.assign(statusLine, { message: '', tone: 'info' }); // "Saved." no longer true
  state.tree = buildTree(state.wb);
  runChecks();
  if (!state.tree.nodes.has(state.selected)) state.selected = '';
  renderOutline();
  if (settings) renderSettings();
  else renderNodeProblems();
  renderToolbar();
  schedulePreview();
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => {
    writeStore(storageKey(state.path), isDirty()
      ? { saved: state.saved, wb: state.wb, at: Date.now() } : undefined);
  }, 600);
}

/** Run an edit as one undo step. */
function edit(fn, opts) {
  snapshot();
  const result = fn();
  changed(opts);
  return result;
}

function restore(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(state.wb));
  state.wb = JSON.parse(from.pop());
  changed({ settings: true });
}

/* ------------------------------------------------------------------------------------ */
/* app shell                                                                            */
/* ------------------------------------------------------------------------------------ */

const app = $('#form-builder');
let ui;

function buildShell() {
  app.textContent = '';
  const frame = h('iframe', { class: 'fb-frame', title: 'Live preview of the form', src: '/tools/form-builder/preview.html' });
  ui = {
    toolbar: h('header', { class: 'fb-toolbar' }),
    banner: h('div', { class: 'fb-banner', hidden: true, role: 'status' }),
    outline: h('nav', { class: 'fb-outline', 'aria-label': 'Form outline' }),
    stage: h('div', { class: 'fb-stage' }, frame),
    settings: h('aside', { class: 'fb-settings', 'aria-label': 'Settings' }),
    frame,
    previewReady: false,
  };
  const previewPane = h(
    'section',
    { class: 'fb-preview', 'aria-label': 'Preview' },
    h('div', { class: 'fb-preview-bar' }, ...Object.keys(DEVICES).map((d) => h('button', {
      type: 'button',
      class: 'fb-device',
      'aria-pressed': String(state.device === d),
      dataset: { device: d },
      onclick: () => { state.device = d; fitPreview(); renderPreviewBar(); },
    }, d)), h('label', { class: 'fb-check' }, h('input', {
      type: 'checkbox',
      checked: state.showHidden,
      onchange: (e) => { state.showHidden = e.target.checked; sendShowHidden(); },
    }), 'Show hidden fields')),
    ui.stage,
  );
  app.append(ui.toolbar, ui.banner, h('div', { class: 'fb-panes' }, ui.outline, previewPane, ui.settings));
  new ResizeObserver(fitPreview).observe(ui.stage);
}

function renderPreviewBar() {
  app.querySelectorAll('.fb-device').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.device === state.device)));
}

function fitPreview() {
  if (!ui) return;
  const width = DEVICES[state.device];
  const box = ui.stage.getBoundingClientRect();
  const scale = Math.min(1, (box.width - 24) / width);
  Object.assign(ui.frame.style, {
    width: `${width}px`,
    height: `${Math.max(200, (box.height - 24) / scale)}px`,
    transform: `scale(${scale})`,
  });
}

function showBanner(message, actions = [], tone = 'info') {
  ui.banner.textContent = '';
  ui.banner.className = `fb-banner fb-banner-${tone}`;
  ui.banner.append(h('p', {}, message), ...actions.map(([label, fn]) => h('button', {
    type: 'button', class: 'fb-button', onclick: () => { ui.banner.hidden = true; fn(); },
  }, label)), h('button', {
    type: 'button', class: 'fb-icon', 'aria-label': 'Dismiss', onclick: () => { ui.banner.hidden = true; },
  }, '×'));
  ui.banner.hidden = false;
}

/** The toolbar message; kept across toolbar redraws. */
const statusLine = { message: '', tone: 'info' };
function status(message, tone = 'info') {
  Object.assign(statusLine, { message, tone });
  const el = $('.fb-status', ui.toolbar);
  if (!el) return;
  el.textContent = message;
  el.dataset.tone = tone;
}

function saveLabel() {
  if (state.saving) return 'Saving…';
  return state.isNew ? 'Create form' : 'Save';
}

function renderToolbar() {
  const dirty = isDirty();
  const canSave = state.mode === 'da' && state.wb && dirty && !state.saving;
  ui.toolbar.textContent = '';
  ui.toolbar.append(...[
    h('h1', { class: 'fb-title' }, 'Form Builder'),
    h('button', {
      type: 'button', class: 'fb-button', onclick: newFormDialog, title: 'Start a new form from a starter',
    }, '+ New form'),
    h('button', {
      type: 'button', class: 'fb-path', onclick: openDialog, title: 'Open another form',
    }, state.path ? `${state.path}.json` : 'Open a form…'),
    state.isNew ? h('span', { class: 'fb-badge fb-new' }, 'New: not saved yet') : null,
    h('span', { class: 'fb-dirty' }, state.wb && dirty && !state.isNew ? '● Unsaved changes' : ''),
    h('span', { class: 'fb-spacer' }),
    h('span', { class: 'fb-status', role: 'status' }),
    h('button', {
      type: 'button', class: 'fb-button', disabled: !state.undo.length, onclick: () => restore(state.undo, state.redo), title: 'Undo (Ctrl+Z)',
    }, 'Undo'),
    h('button', {
      type: 'button', class: 'fb-button', disabled: !state.redo.length, onclick: () => restore(state.redo, state.undo), title: 'Redo (Ctrl+Shift+Z)',
    }, 'Redo'),
    h('button', {
      type: 'button',
      class: 'fb-button',
      disabled: state.mode !== 'da' || !state.wb || state.saving,
      onclick: previewDialog,
      title: state.mode === 'da'
        ? 'Preview the form, the sheets it uses and its page (nothing is published)'
        : 'Open the builder from Document Authoring to preview',
    }, 'Preview'),
    h('button', {
      type: 'button',
      class: 'fb-button fb-primary',
      disabled: !canSave,
      onclick: () => save(),
      title: state.mode === 'da' ? 'Save to Document Authoring (Ctrl+S)' : 'Open the builder from Document Authoring to save',
    }, saveLabel()),
  ].filter(Boolean));
  if (state.mode !== 'da') status(READ_ONLY);
  else status(statusLine.message, statusLine.tone);
}

/* ------------------------------------------------------------------------------------ */
/* open / new / load / save                                                             */
/* ------------------------------------------------------------------------------------ */

/** Show a workbook in the builder (loaded from a sheet, or new from a starter). */
function show(path, wb, { isNew = false } = {}) {
  Object.assign(state, {
    path, wb, isNew, saved: isNew ? null : JSON.parse(JSON.stringify(wb)), undo: [], redo: [], selected: '',
  });
  if (!isNew) remember(path);
  const url = new URL(window.location.href);
  url.searchParams.delete('new');
  if (isNew) url.searchParams.delete('form');
  else url.searchParams.set('form', path);
  window.history.replaceState(null, '', url);
  state.tree = buildTree(state.wb);
  runChecks();
  state.selected = state.tree.forms[0]?.key || '';
  ui.banner.hidden = true;
  renderOutline();
  renderSettings();
  renderToolbar();
  sendRender();
}

async function load(path) {
  const clean = normalisePath(path);
  status(`Opening ${clean}…`);
  let wb;
  try {
    wb = await fetchSheet(clean);
  } catch (e) {
    status(e.message, 'error');
    return false;
  }
  show(clean, wb);
  status(state.mode === 'da' ? '' : READ_ONLY);
  const backup = readStore(storageKey(clean), null);
  if (backup?.wb && backup.saved && !sameContent(backup.wb, wb)) {
    const stale = !sameContent(backup.saved, wb);
    showBanner(
      stale
        ? 'You have unsaved changes from an earlier visit, but the sheet has changed since. Restoring them would overwrite those changes when you save.'
        : `You have unsaved changes from ${new Date(backup.at).toLocaleString()}.`,
      [['Restore them', () => { edit(() => { state.wb = backup.wb; }, { settings: true }); }],
        ['Discard', () => writeStore(storageKey(clean), undefined)]],
      stale ? 'warn' : 'info',
    );
  }
  return true;
}

async function save(force = false) {
  if (state.mode !== 'da' || state.saving || !state.wb) return false;
  let ok = false;
  state.saving = true;
  renderToolbar();
  status(state.isNew ? 'Creating the sheet…' : 'Saving…');
  try {
    if (state.isNew) {
      // never overwrite: a new form only goes where nothing exists yet
      if (await state.da.exists(state.path)) {
        showBanner(
          `A file already exists at ${state.path}.json. Choose another name, or open that one.`,
          [['Rename…', () => newFormDialog({ keep: true })], ['Open it (lose this one)', () => load(state.path)]],
          'warn',
        );
        status('Not saved.', 'error');
        return false;
      }
    } else if (!force) {
      const latest = await fetchSheet(state.path);
      if (!sameContent(latest, state.saved)) {
        showBanner(
          'Someone changed this sheet since you opened it. Saving now would overwrite their changes.',
          [['Save anyway', () => save(true)], ['Load their version (lose mine)', () => load(state.path)]],
          'warn',
        );
        status('Not saved.', 'error');
        return false;
      }
    }
    const created = state.isNew;
    state.saved = await state.da.putSheet(state.path, state.wb);
    state.isNew = false;
    remember(state.path);
    const url = new URL(window.location.href);
    url.searchParams.set('form', state.path);
    window.history.replaceState(null, '', url);
    writeStore(storageKey(state.path), undefined);
    ok = true;
    status(created
      ? `Created ${state.path}.json. Use Preview to see it on the site.`
      : 'Saved. Use Preview to update the preview site.', 'ok');
  } catch (e) {
    status(e.message, 'error');
  } finally {
    state.saving = false;
    renderToolbar();
  }
  return ok;
}

function dialogShell(title) {
  const id = nextId('fb-dlg');
  const dialog = h('dialog', { class: 'fb-dialog', 'aria-labelledby': id });
  const close = () => { dialog.close(); dialog.remove(); };
  dialog.addEventListener('cancel', () => dialog.remove());
  dialog.append(h('h2', { id }, title));
  return { dialog, close };
}

/** New form: name + folder + starter. Built in memory; "Create form" writes the sheet. */
function newFormDialog({ keep = false } = {}) {
  const { dialog, close } = dialogShell('New form');
  const keepName = keep && state.isNew ? text(state.tree?.forms[0]?.row.Title) : '';
  const name = h('input', {
    type: 'text', id: 'fb-new-name', value: keepName, placeholder: 'e.g. Coach sign-up', required: true, 'aria-describedby': 'fb-new-file',
  });
  const folder = h('input', {
    type: 'text', id: 'fb-new-folder', value: keep && state.isNew ? state.path.replace(/\/[^/]*$/, '') : FORMS_FOLDER,
  });
  const file = h('p', { class: 'fb-hint', id: 'fb-new-file' });
  const message = h('p', { class: 'fb-hint fb-error', role: 'alert' });
  const target = () => `${normalisePath(folder.value)}/${fileName(name.value)}`;
  const update = () => { file.textContent = fileName(name.value) ? `Saved as ${target()}.json` : 'Type a name to see where it is saved.'; };
  name.addEventListener('input', update);
  folder.addEventListener('input', update);
  update();
  const starters = h('fieldset', { class: 'fb-starters' }, h('legend', {}, 'Start from'), STARTERS.map((s, i) => h(
    'label',
    { class: 'fb-starter' },
    h('input', {
      type: 'radio', name: 'fb-starter', value: s.id, checked: i === 0,
    }),
    h('span', {}, h('strong', {}, s.label), h('span', { class: 'fb-hint' }, s.description)),
  )));
  const create = async (e) => {
    e.preventDefault();
    message.textContent = '';
    if (!fileName(name.value)) { message.textContent = 'Give the form a name.'; name.focus(); return; }
    if (!keep && isDirty() && !window.confirm('Discard your unsaved changes?')) return; // eslint-disable-line no-alert
    const path = target();
    try {
      if (state.mode === 'da' && await state.da.exists(path)) {
        message.textContent = `${path}.json already exists. Choose another name or folder.`;
        return;
      }
      if (keep && state.isNew) {
        state.path = path; // rename the unsaved form, keep its content
        renderToolbar();
        close();
        save();
        return;
      }
      const starterId = dialog.querySelector('input[name="fb-starter"]:checked')?.value || STARTERS[0].id;
      const wb = fromStarter(await loadStarter(starterId), text(name.value));
      show(path, wb, { isNew: true });
      status(state.mode === 'da' ? 'New form: press "Create form" to save it.' : READ_ONLY);
      close();
    } catch (err) {
      message.textContent = err.message;
    }
  };
  dialog.append(h(
    'form',
    { onsubmit: create },
    h('div', { class: 'fb-field' }, h('label', { htmlFor: 'fb-new-name' }, 'Form name'), name, file),
    h('div', { class: 'fb-field' }, h('label', { htmlFor: 'fb-new-folder' }, 'Folder'), folder),
    keep ? null : starters,
    message,
    h(
      'div',
      { class: 'fb-dialog-actions' },
      h('button', { type: 'button', class: 'fb-button', onclick: close }, 'Cancel'),
      h('button', { type: 'submit', class: 'fb-button fb-primary' }, keep ? 'Save here' : 'Create'),
    ),
  ));
  document.body.append(dialog);
  dialog.showModal();
  name.focus();
}

/**
 * Preview: save first if needed, then preview the form sheet, the sheets it uses and the page
 * that shows it, one by one, with a result per file. Updates the preview site only.
 */
function previewDialog() {
  const { dialog, close } = dialogShell('Preview');
  const unsaved = isDirty() || state.isNew;
  const files = [
    { path: `${state.path}.json`, why: 'This form', fixed: true },
    ...sheetDependencies(state.wb).filter((d) => d.path !== `${state.path}.json`),
  ];
  const pageInput = h('input', {
    type: 'text', id: 'fb-preview-page', value: pageFor(state.path), placeholder: '/drafts/udit/my-page',
  });
  const list = h('ul', { class: 'fb-preview-list' });
  const items = files.map((f) => {
    const box = h('input', { type: 'checkbox', checked: true, disabled: f.fixed });
    const result = h('span', { class: 'fb-preview-result' });
    list.append(h('li', {}, h('label', { class: 'fb-check' }, box, h('span', {}, h('strong', {}, f.why), h('span', { class: 'fb-hint' }, f.path))), result));
    return { ...f, box, result };
  });
  const pageResult = h('span', { class: 'fb-preview-result' });
  const done = h('div', { class: 'fb-preview-done' });
  const run = h('button', { type: 'submit', class: 'fb-button fb-primary' }, unsaved ? 'Save and preview' : 'Preview');
  const mark = (el, phase, message) => {
    el.dataset.state = phase;
    el.textContent = { busy: '… previewing', ok: '✓ previewed', fail: `✗ ${message}` }[phase];
  };
  const start = async (e) => {
    e.preventDefault();
    run.disabled = true;
    done.textContent = '';
    if (unsaved && !(await save())) {
      done.append(h('p', { class: 'fb-problem fb-problem-error' }, 'Not previewed: the form could not be saved. See the message in the toolbar.'));
      run.disabled = false;
      return;
    }
    const page = text(pageInput.value) ? normalisePath(pageInput.value) : '';
    setPageFor(state.path, page);
    let failed = 0;
    const todo = items.filter((i) => i.box.checked).map((i) => ({ path: i.path, el: i.result }));
    if (page) todo.push({ path: page, el: pageResult });
    // one at a time: the form sheet first, the page last (so it renders with fresh sheets)
    await todo.reduce(async (prev, t) => {
      await prev;
      mark(t.el, 'busy');
      const r = await state.da.preview(t.path);
      if (r.ok) mark(t.el, 'ok');
      else { failed += 1; mark(t.el, 'fail', r.message); }
    }, Promise.resolve());
    run.disabled = false;
    run.textContent = 'Preview again';
    done.append(h('p', { class: failed ? 'fb-problem fb-problem-warn' : 'fb-rule-summary' }, failed
      ? `${failed} of ${todo.length} could not be previewed.`
      : 'Done. The preview site is updated (nothing was published).'));
    if (page && pageResult.dataset.state === 'ok') {
      done.append(h('a', {
        class: 'fb-button fb-primary', href: `${window.location.origin}${page}`, target: '_blank', rel: 'noopener',
      }, 'Open the page preview'));
    }
    status(failed ? 'Preview finished with problems.' : 'Previewed.', failed ? 'error' : 'ok');
  };
  dialog.append(h(
    'form',
    { onsubmit: start },
    unsaved ? h('p', { class: 'fb-hint' }, 'You have unsaved changes: they are saved first.') : null,
    h('h3', {}, 'Sheets'),
    list,
    h('div', { class: 'fb-field' }, h('label', { htmlFor: 'fb-preview-page' }, 'Page with this form (optional)'), h('div', { class: 'fb-row' }, pageInput, pageResult)),
    h('p', { class: 'fb-hint' }, 'Previewing updates the preview site only. Nothing is published live.'),
    done,
    h(
      'div',
      { class: 'fb-dialog-actions' },
      h('button', { type: 'button', class: 'fb-button', onclick: close }, 'Close'),
      run,
    ),
  ));
  document.body.append(dialog);
  dialog.showModal();
  run.focus();
}

function openDialog() {
  const { dialog, close } = dialogShell('Open a form');
  const input = h('input', {
    type: 'text', id: 'fb-open-path', placeholder: `${FORMS_FOLDER}/my-form`, value: state.isNew ? '' : state.path,
  });
  const list = h('ul', { class: 'fb-file-list' });
  const folder = h('input', { type: 'text', id: 'fb-open-folder', value: state.path ? state.path.replace(/\/[^/]*$/, '') || '/' : FORMS_FOLDER });
  const message = h('p', { class: 'fb-hint' });
  const open = async (path) => {
    if (isDirty() && !window.confirm('Discard your unsaved changes?')) return; // eslint-disable-line no-alert
    if (await load(path)) close();
    else message.textContent = $('.fb-status', ui.toolbar)?.textContent || 'Could not open that form.';
  };
  const fileItem = (path) => h('li', {}, h('button', { type: 'button', class: 'fb-link', onclick: () => open(path) }, `${path}.json`));
  const browse = async () => {
    list.textContent = '';
    try {
      const files = (await listFolder(normalisePath(folder.value))).map((i) => i.path);
      if (!files.length) list.append(h('li', { class: 'fb-hint' }, 'No sheets in this folder.'));
      files.forEach((f) => list.append(fileItem(f)));
    } catch (e) {
      list.append(h('li', { class: 'fb-hint' }, e.message));
    }
  };
  const recent = readStore(RECENT_KEY, []);
  dialog.append(
    h('form', {
      onsubmit: (e) => { e.preventDefault(); open(input.value); },
    }, h('label', { htmlFor: 'fb-open-path' }, 'Sheet path'), h('div', { class: 'fb-row' }, input, h('button', { type: 'submit', class: 'fb-button fb-primary' }, 'Open'))),
    message,
    recent.length ? h('div', {}, h('h3', {}, 'Recent'), h('ul', { class: 'fb-file-list' }, recent.map(fileItem))) : null,
    state.mode === 'da' ? h('div', {}, h('h3', {}, 'Browse'), h('form', {
      class: 'fb-row', onsubmit: (e) => { e.preventDefault(); browse(); },
    }, h('label', { htmlFor: 'fb-open-folder', class: 'fb-visually-hidden' }, 'Folder'), folder, h('button', { type: 'submit', class: 'fb-button' }, 'List')), list) : h('p', { class: 'fb-hint' }, 'Browsing folders works when the builder is opened from Document Authoring.'),
    h('div', { class: 'fb-dialog-actions' }, h('button', { type: 'button', class: 'fb-button', onclick: () => { close(); newFormDialog(); } }, '+ New form instead'), h('button', { type: 'button', class: 'fb-button', onclick: close }, 'Cancel')),
  );
  document.body.append(dialog);
  dialog.showModal();
  if (state.mode === 'da') browse();
}

/* ------------------------------------------------------------------------------------ */
/* outline                                                                              */
/* ------------------------------------------------------------------------------------ */

const typeOf = (node) => {
  if (node.type === 'form') return 'Form';
  if (node.type === 'broken') return 'Problem';
  const t = TYPES[node.kind];
  return t.typeLabel ? t.typeLabel(node.row) : t.label;
};
const labelOf = (node) => {
  if (node.type === 'broken') return node.id || '(no ID)';
  const t = TYPES[node.kind];
  return text(node.row[t.labelCol]) || text(node.row[t.nameCol]) || text(node.row['Aria Label']) || node.id;
};
const parentOf = (node) => state.tree.nodes.get(keyOf('form-container', node.parentId));

function select(key, { scroll = true } = {}) {
  state.selected = key;
  app.querySelectorAll('.fb-node-row[aria-current]').forEach((el) => el.removeAttribute('aria-current'));
  app.querySelectorAll('.fb-node-row').forEach((el) => {
    if (el.dataset.key === key) el.setAttribute('aria-current', 'true');
  });
  renderSettings();
  ui.frame.contentWindow?.postMessage({ type: 'fb-select', key, scroll }, window.location.origin);
}

/** Where a new item goes: after the selected field, inside the selected section/form. */
function insertionPoint() {
  const node = state.tree.nodes.get(state.selected);
  if (!node || node.type === 'broken') return { containerId: state.tree.forms[0]?.id, afterKey: null };
  if (node.kind === 'form-container') return { containerId: node.id, afterKey: null };
  return { containerId: node.parentId, afterKey: node.key };
}

function addItem(item) {
  const { containerId, afterKey } = insertionPoint();
  if (!containerId) return;
  const values = { ...item.values };
  const type = TYPES[item.kind];
  if (type.nameCol) values[type.nameCol] = camelCase(values[type.labelCol]);
  const key = edit(() => addNode(state.wb, item.kind, containerId, values, {
    afterKey, columns: type.columns,
  }));
  // make the new field's "Saved as" unique as well
  const node = state.tree.nodes.get(key);
  const col = TYPES[item.kind].nameCol;
  if (col) {
    const names = new Set([...state.tree.nodes.values()]
      .filter((n) => n !== node && n.row && TYPES[n.kind]?.nameCol)
      .map(dataName));
    let name = node.row[col];
    for (let i = 2; names.has(name); i += 1) name = `${node.row[col]}${i}`;
    node.row[col] = name;
  }
  select(key);
  changed();
}

let dragKey = '';
function dropZone(e, row) {
  const box = row.getBoundingClientRect();
  const y = (e.clientY - box.top) / box.height;
  const node = state.tree.nodes.get(row.dataset.key);
  if (node.type === 'form') return 'into';
  if (node.kind === 'form-container') {
    if (y < 0.3) return 'before';
    return y > 0.7 ? 'after' : 'into';
  }
  return y < 0.5 ? 'before' : 'after';
}

function drop(targetKey, zone) {
  const target = state.tree.nodes.get(targetKey);
  if (!target || !dragKey || dragKey === targetKey) return;
  const ok = edit(() => {
    if (zone === 'into') return moveNode(state.wb, dragKey, target.id, null);
    const parent = parentOf(target);
    if (!parent) return false;
    if (zone === 'before') return moveNode(state.wb, dragKey, parent.id, target.key);
    const sibs = parent.children;
    const next = sibs[sibs.indexOf(target) + 1];
    return moveNode(state.wb, dragKey, parent.id, next && next.key !== dragKey ? next.key : null);
  });
  if (!ok) {
    state.undo.pop();
    status('A section can\'t be moved inside itself.', 'error');
  }
  select(dragKey, { scroll: false });
}

function nodeRow(node, depth) {
  const flags = [];
  if (node.row && text(node.row.Conditions)) {
    const summary = summarise(parseRule(node.row), ruleFields(state.tree, node));
    flags.push(h('span', { class: 'fb-flag', title: `Shown when ${summary}` }, '⚡'));
  }
  const issues = problemsOf(node.key);
  if (issues.length) {
    flags.push(h('span', {
      class: `fb-flag ${issues.some((p) => p.level === 'error') ? 'fb-warn' : 'fb-caution'}`,
      title: issues.map((p) => p.message).join('\n'),
    }, '⚠'));
  }
  if (node.row && TYPES[node.kind] && /^(true|yes)$/i.test(text(node.row.Required))) flags.push(h('span', { class: 'fb-flag fb-req', title: 'Required' }, '*'));
  if (node.type === 'broken') flags.push(h('span', { class: 'fb-flag fb-warn', title: node.problem }, '⚠'));
  if (node.implicit) flags.push(h('span', { class: 'fb-flag', title: 'Not listed in the order tab: shown at the end of its parent, full width.' }, '↧'));
  const movable = node.type !== 'form';
  const row = h(
    'div',
    {
      class: `fb-node-row fb-type-${node.type}`,
      dataset: { key: node.key },
      draggable: movable,
      style: `--depth: ${depth}`,
      'aria-current': state.selected === node.key ? 'true' : null,
    },
    movable ? h('span', { class: 'fb-handle', 'aria-hidden': 'true' }, '⠿') : null,
    h('button', {
      type: 'button', class: 'fb-node', onclick: () => select(node.key), title: node.problem || null,
    }, h('span', { class: 'fb-badge' }, typeOf(node)), h('span', { class: 'fb-node-label' }, labelOf(node)), flags),
    movable ? h(
      'span',
      { class: 'fb-node-actions' },
      h('button', {
        type: 'button', class: 'fb-icon', 'aria-label': `Move ${labelOf(node)} up`, onclick: () => { edit(() => nudgeNode(state.wb, node.key, -1)); },
      }, '↑'),
      h('button', {
        type: 'button', class: 'fb-icon', 'aria-label': `Move ${labelOf(node)} down`, onclick: () => { edit(() => nudgeNode(state.wb, node.key, 1)); },
      }, '↓'),
    ) : null,
  );
  if (movable) {
    row.addEventListener('dragstart', (e) => {
      dragKey = node.key;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', node.key);
      row.classList.add('fb-dragging');
    });
    row.addEventListener('dragend', () => {
      dragKey = '';
      app.querySelectorAll('.fb-dragging, [data-drop]').forEach((el) => { el.classList.remove('fb-dragging'); delete el.dataset.drop; });
    });
  }
  row.addEventListener('dragover', (e) => {
    if (!dragKey || dragKey === node.key) return;
    e.preventDefault();
    row.dataset.drop = dropZone(e, row);
  });
  row.addEventListener('dragleave', () => { delete row.dataset.drop; });
  row.addEventListener('drop', (e) => {
    e.preventDefault();
    const zone = dropZone(e, row);
    delete row.dataset.drop;
    drop(node.key, zone);
  });
  return row;
}

function nodeTree(node, depth) {
  const li = h('li', { class: 'fb-tree-item' }, nodeRow(node, depth));
  if (node.children) {
    const ul = h('ul', { class: 'fb-tree' });
    node.children.forEach((c) => ul.append(nodeTree(c, depth + 1)));
    if (!node.children.length) ul.append(h('li', { class: 'fb-empty', style: `--depth: ${depth + 1}` }, 'Empty: drop fields here, or select it and use + Add.'));
    li.append(ul);
  }
  return li;
}

function renderOutline() {
  ui.outline.textContent = '';
  if (!state.wb) {
    ui.outline.append(h('p', { class: 'fb-hint' }, 'Open a form to start.'));
    return;
  }
  const menuId = nextId('fb-add');
  const menu = h('div', {
    class: 'fb-add-menu', id: menuId, hidden: true, role: 'menu',
  }, ADD_MENU.map((item) => h('button', {
    type: 'button',
    role: 'menuitem',
    class: 'fb-add-item',
    onclick: () => { menu.hidden = true; addItem(item); },
  }, item.label)));
  const addButton = h('button', {
    type: 'button',
    class: 'fb-button fb-primary',
    'aria-haspopup': 'menu',
    'aria-controls': menuId,
    onclick: () => { menu.hidden = !menu.hidden; addButton.setAttribute('aria-expanded', String(!menu.hidden)); },
  }, '+ Add');
  const where = insertionPoint();
  const target = state.tree.nodes.get(keyOf('form-container', where.containerId));
  ui.outline.append(
    h('div', { class: 'fb-outline-head' }, addButton, h('span', { class: 'fb-hint' }, target ? `into “${labelOf(target)}”` : '')),
    menu,
    h('ul', { class: 'fb-tree fb-root' }, state.tree.forms.map((f) => nodeTree(f, 0))),
  );
  if (state.tree.orphans.length) {
    ui.outline.append(h('h2', { class: 'fb-outline-sub' }, 'Not placed'), h('ul', { class: 'fb-tree' }, state.tree.orphans.map((n) => nodeTree(n, 0))));
  }
  if (state.problems.length) {
    const errors = state.problems.filter((p) => p.level === 'error').length;
    ui.outline.append(h(
      'details',
      { class: 'fb-problems', open: errors > 0 },
      h('summary', {}, `⚠ ${state.problems.length} rule ${state.problems.length === 1 ? 'problem' : 'problems'}`),
      h('ul', {}, state.problems.map((p) => h('li', { class: `fb-problem fb-problem-${p.level}` }, h('button', {
        type: 'button', class: 'fb-link', onclick: () => select(p.key),
      }, labelOf(state.tree.nodes.get(p.key))), ': ', p.message))),
    ));
  }
}

/* ------------------------------------------------------------------------------------ */
/* settings                                                                             */
/* ------------------------------------------------------------------------------------ */

const fresh = (node) => state.tree.nodes.get(node.key) || node;
const formNodeOf = (node) => formOf(state.tree, fresh(node));
const isNameCol = (node, col) => node.type === 'field'
  && (col === TYPES[node.kind]?.nameCol || col === 'API Element Name');

/** After the "Saved as" name changed: point rules at the new name. */
function followRename(node, before) {
  const after = dataName(fresh(node));
  if (!before || !after || before === after) return;
  const n = renameField(state.tree, formNodeOf(node), before, after);
  if (n) {
    changed();
    status(`Updated ${n} ${n === 1 ? 'rule' : 'rules'} to use "${after}".`, 'ok');
  }
}

/** Re-render settings (a select/toggle can change which settings apply), keeping focus. */
function refreshSettings(focusId) {
  const col = document.getElementById(focusId)?.dataset.col;
  renderSettings();
  if (col) ui.settings.querySelector(`[data-col="${CSS.escape(col)}"]`)?.focus();
}

/** A discrete change (toggle, select, list edit) = exactly one undo step. */
function commitCell(row, col, value) {
  state.typing = false;
  setCell(row, col, value);
  state.typing = false;
}

function setCell(row, col, value) {
  if (!state.typing) {
    snapshot();
    state.typing = true;
  }
  row[col] = value;
  changed();
}

function control(row, f, node) {
  const id = nextId('fb-f');
  const value = String(row[f.col] ?? '');
  const hint = f.hint ? h('p', { class: 'fb-hint', id: `${id}-hint` }, f.hint) : null;
  const described = hint ? `${id}-hint` : null;
  const onText = (e) => setCell(row, f.col, e.target.value);
  const wrap = (input, inline = false) => h(
    'div',
    { class: `fb-field${inline ? ' fb-field-inline' : ''}` },
    inline ? null : h('label', { htmlFor: id }, f.label),
    input,
    inline ? h('label', { htmlFor: id }, f.label) : null,
    hint,
  );
  switch (f.input) {
    case 'toggle':
      return wrap(h('input', {
        type: 'checkbox',
        id,
        checked: isOn(value),
        'aria-describedby': described,
        dataset: { col: f.col },
        onchange: (e) => { commitCell(row, f.col, e.target.checked ? 'true' : ''); refreshSettings(id); },
      }), true);
    case 'select': {
      const opts = [...f.options];
      const match = opts.find(([v]) => v.toLowerCase() === value.toLowerCase());
      if (value && !match) opts.push([value, value]);
      const picker = h('select', {
        id,
        'aria-describedby': described,
        dataset: { col: f.col },
        onchange: (e) => { commitCell(row, f.col, e.target.value); refreshSettings(id); },
      }, opts.map(([v, l]) => h('option', { value: v, selected: match ? v === match[0] : v === value }, l)));
      return wrap(picker);
    }
    case 'textarea':
      return wrap(h('textarea', {
        id, rows: 3, value, placeholder: f.placeholder, 'aria-describedby': described, oninput: onText,
      }));
    case 'number':
      return wrap(h('input', {
        type: 'number', id, value, min: f.min, max: f.max, placeholder: f.placeholder, 'aria-describedby': described, oninput: onText,
      }));
    case 'options':
      return optionsEditor(row, f, id, node);
    case 'rule':
      return ruleBuilder(row, node, id);
    default: {
      const input = h('input', {
        type: 'text', id, value, placeholder: f.placeholder, 'aria-describedby': described, oninput: onText,
      });
      if (node && isNameCol(node, f.col)) {
        let before = '';
        input.addEventListener('focus', () => { before = dataName(fresh(node)); });
        input.addEventListener('change', () => followRename(node, before));
      }
      return wrap(input);
    }
  }
}

function optionsEditor(row, f, id, node) {
  const effective = (o) => o.value || o.label;
  const usedBy = (value) => dependents(state.tree, formNodeOf(node), dataName(fresh(node)), value);
  const parse = () => String(row[f.col] || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .map((l) => {
      const at = l.lastIndexOf('|');
      return at < 0 ? { label: l, value: '' } : { label: l.slice(0, at).trim(), value: l.slice(at + 1).trim() };
    });
  let items = parse();
  const write = (discrete = false) => {
    (discrete ? commitCell : setCell)(row, f.col, items.filter((o) => o.label || o.value)
      .map((o) => (o.value && o.value !== o.label ? `${o.label} | ${o.value}` : o.label || o.value)).join('\n'));
  };
  const list = h('ol', { class: 'fb-options', 'aria-labelledby': `${id}-label` });
  const raw = h('textarea', {
    id: `${id}-raw`,
    rows: 6,
    hidden: true,
    'aria-label': 'Options as text, one per line: Label | saved value',
    oninput: (e) => { setCell(row, f.col, e.target.value); items = parse(); },
  });
  const draw = () => {
    list.textContent = '';
    items.forEach((o, i) => {
      const move = (d) => {
        const j = i + d;
        if (j < 0 || j >= items.length) return;
        [items[i], items[j]] = [items[j], items[i]];
        write(true);
        draw();
      };
      // the saved value is what rules test: keep them pointing at it when it changes
      let before = '';
      const rememberValue = () => { before = effective(o); };
      const follow = () => {
        const after = effective(o);
        const n = renameValue(state.tree, formNodeOf(node), dataName(fresh(node)), before, after);
        if (n) {
          changed();
          status(`Updated ${n} ${n === 1 ? 'rule' : 'rules'} to use "${after}".`, 'ok');
        }
        before = after;
      };
      const labelIn = h('input', {
        type: 'text',
        value: o.label,
        'aria-label': `Option ${i + 1} label`,
        placeholder: 'Label',
        oninput: (e) => { o.label = e.target.value; write(); },
      });
      const valueIn = h('input', {
        type: 'text',
        value: o.value,
        'aria-label': `Option ${i + 1} saved value`,
        placeholder: 'Saved as (same as label)',
        oninput: (e) => { o.value = e.target.value; write(); },
      });
      [labelIn, valueIn].forEach((el) => {
        el.addEventListener('focus', rememberValue);
        el.addEventListener('change', follow);
      });
      list.append(h(
        'li',
        { class: 'fb-option' },
        labelIn,
        valueIn,
        h('button', {
          type: 'button', class: 'fb-icon', 'aria-label': `Move option ${i + 1} up`, onclick: () => move(-1),
        }, '↑'),
        h('button', {
          type: 'button', class: 'fb-icon', 'aria-label': `Move option ${i + 1} down`, onclick: () => move(1),
        }, '↓'),
        h('button', {
          type: 'button',
          class: 'fb-icon',
          'aria-label': `Remove option ${i + 1}`,
          onclick: () => {
            const users = usedBy(effective(o));
            if (users.length) {
              const names = users.map((u) => `“${labelOf(u)}”`).join(', ');
              // eslint-disable-next-line no-alert
              if (!window.confirm(`${names} ${users.length === 1 ? 'shows' : 'show'} only for “${o.label}”. Remove this option and those conditions?`)) return;
            }
            items.splice(i, 1);
            write(true);
            if (users.length) {
              removeReferences(state.tree, formNodeOf(node), dataName(fresh(node)), effective(o));
              changed();
            }
            draw();
          },
        }, '×'),
      ));
    });
  };
  draw();
  const asText = h('button', {
    type: 'button',
    class: 'fb-link',
    'aria-expanded': 'false',
    onclick: () => {
      raw.hidden = !raw.hidden;
      list.hidden = !raw.hidden;
      asText.setAttribute('aria-expanded', String(!raw.hidden));
      asText.textContent = raw.hidden ? 'Edit as text' : 'Back to list';
      if (raw.hidden) { items = parse(); draw(); } else raw.value = String(row[f.col] || '');
    },
  }, 'Edit as text');
  return h(
    'div',
    { class: 'fb-field' },
    h('span', { class: 'fb-label', id: `${id}-label` }, f.label),
    list,
    raw,
    h('div', { class: 'fb-row' }, h('button', {
      type: 'button',
      class: 'fb-button',
      onclick: () => { items.push({ label: `Option ${items.length + 1}`, value: '' }); write(true); draw(); },
    }, '+ Add option'), asText),
    h('p', { class: 'fb-hint' }, 'Leave "Saved as" empty when the saved value is the same as the label.'),
  );
}

const OTHER = '__other__';

/**
 * The rule builder: "Show this when [field] [is] [value]", ALL / ANY, as many conditions as
 * needed. Fields are this form's fields by label; values are the field's options by label
 * (codes are stored). Writes the same Conditions / Logical Operator cells the block reads.
 */
function ruleBuilder(row, node, id) {
  const box = h('div', { class: 'fb-rule', id });
  const rule = parseRule(row);
  let asText = false;
  const fieldsNow = () => ruleFields(state.tree, node).map((f) => ({
    ...f, options: f.options || sourceOptions.get(f.source) || null,
  }));
  ruleFields(state.tree, node).forEach((f) => loadSource(f.source));

  /** Write the rule. `typing` keeps one undo step while a value is typed. */
  const apply = ({ typing = false, redraw = true } = {}) => {
    if (!typing || !state.typing) snapshot();
    state.typing = typing;
    writeRule(row, rule);
    changed();
    if (redraw) draw();
    else summaryEl.textContent = summaryText();
  };
  const summaryEl = h('p', { class: 'fb-rule-summary', 'aria-live': 'polite' });
  const summaryText = () => (rule.clauses.length || rule.unreadable.length
    ? `Shown when ${summarise(rule, fieldsNow())}.`
    : 'Always shown.');

  const newClause = (fields) => {
    const f = fields[0];
    if (!f) return { field: '', op: '!=', value: '' };
    if (f.options?.length) return { field: f.name, op: '=', value: f.options[0].value };
    return { field: f.name, op: '!=', value: '' }; // "is not empty"
  };

  const clauseRow = (clause, i, fields) => {
    const field = fields.find((f) => f.name === clause.field);
    const focusKey = (part) => `${i}:${part}`;
    const fieldSel = h('select', {
      'aria-label': `Condition ${i + 1}: field`,
      dataset: { focus: focusKey('field') },
      onchange: (e) => {
        if (e.target.value === OTHER) {
          Object.assign(clause, {
            field: '', op: '!=', value: '', other: true,
          });
          draw();
          box.querySelector(`[data-focus="${focusKey('other')}"]`)?.focus();
          return;
        }
        const next = fields.find((f) => f.name === e.target.value);
        Object.assign(clause, newClause([next]), { other: false });
        apply();
        box.querySelector(`[data-focus="${focusKey('field')}"]`)?.focus();
      },
    }, fields.map((f) => h('option', { value: f.name, selected: f.name === clause.field && !clause.other }, f.label)));
    if (clause.field && !field) fieldSel.append(h('option', { value: clause.field, selected: true }, `${clause.field} (not a field in this form)`));
    fieldSel.append(h('option', { value: OTHER, selected: !!clause.other }, 'Another data value…'));
    const other = clause.other ? h('input', {
      type: 'text',
      value: clause.field,
      placeholder: 'data name, e.g. memberType',
      'aria-label': `Condition ${i + 1}: data name`,
      dataset: { focus: focusKey('other') },
      oninput: (e) => {
        clause.field = e.target.value.trim();
        apply({ typing: true, redraw: false });
      },
    }) : null;

    const ops = operatorsFor(field);
    const current = clause.value ? clause.op : `${clause.op} `;
    const opSel = h('select', {
      'aria-label': `Condition ${i + 1}: comparison`,
      dataset: { focus: focusKey('op') },
      onchange: (e) => {
        const v = e.target.value;
        const empty = v.endsWith(' ');
        clause.op = v.trim();
        if (empty) clause.value = '';
        else if (!clause.value) clause.value = field?.options?.[0]?.value || '';
        apply();
        box.querySelector(`[data-focus="${focusKey('op')}"]`)?.focus();
      },
    }, ops.map(([v, l]) => h('option', { value: v, selected: v === current }, l)));

    let valueEl = null;
    if (clause.value || !current.endsWith(' ')) {
      if (field?.options?.length) {
        valueEl = h('select', {
          'aria-label': `Condition ${i + 1}: value`,
          dataset: { focus: focusKey('value') },
          onchange: (e) => { clause.value = e.target.value; apply(); box.querySelector(`[data-focus="${focusKey('value')}"]`)?.focus(); },
        }, field.options.map((o) => h('option', { value: o.value, selected: o.value === clause.value }, o.label)));
        if (clause.value && !field.options.some((o) => o.value === clause.value)) {
          valueEl.append(h('option', { value: clause.value, selected: true }, `${clause.value} (not an option)`));
        }
      } else {
        valueEl = h('input', {
          type: 'text',
          value: clause.value,
          placeholder: field?.source ? 'loading options…' : 'value',
          'aria-label': `Condition ${i + 1}: value`,
          dataset: { focus: focusKey('value') },
          oninput: (e) => {
            clause.value = e.target.value.trim();
            apply({ typing: true, redraw: false });
          },
        });
      }
    }
    return h(
      'li',
      { class: 'fb-clause' },
      h('div', { class: 'fb-clause-main' }, fieldSel, other, opSel, valueEl),
      h('button', {
        type: 'button',
        class: 'fb-icon',
        'aria-label': `Remove condition ${i + 1}`,
        onclick: () => { rule.clauses.splice(i, 1); apply(); },
      }, '×'),
    );
  };

  function draw() {
    box.textContent = '';
    const fields = fieldsNow();
    const on = rule.clauses.length > 0 || rule.unreadable.length > 0;
    const name = nextId('fb-mode');
    const mode = h(
      'div',
      { class: 'fb-row fb-rule-mode', role: 'radiogroup', 'aria-label': 'When to show' },
      h('label', { class: 'fb-check' }, h('input', {
        type: 'radio',
        name,
        checked: !on,
        onchange: () => { rule.clauses = []; rule.unreadable = []; apply(); },
      }), 'Always show'),
      h('label', { class: 'fb-check' }, h('input', {
        type: 'radio',
        name,
        checked: on,
        disabled: !fields.length,
        onchange: () => { rule.clauses = [newClause(fields)]; apply(); },
      }), 'Only show when…'),
    );
    box.append(mode);
    if (!fields.length) {
      box.append(h('p', { class: 'fb-hint' }, 'Add another field to this form first: rules depend on other fields\' answers.'));
    }
    if (asText) {
      const ta = h('textarea', {
        rows: 4,
        value: String(row.Conditions || ''),
        'aria-label': 'Conditions as text, one per line: field = value',
        oninput: (e) => { setCell(row, 'Conditions', e.target.value); },
      });
      box.append(ta, h('p', { class: 'fb-hint' }, 'One per line: field = value, field != value; nothing after = / != means empty / not empty.'));
    } else if (on) {
      if (rule.clauses.length > 1) {
        box.append(h('label', { class: 'fb-rule-match' }, 'Show when ', h('select', {
          'aria-label': 'Match',
          onchange: (e) => { rule.match = e.target.value; apply(); },
        }, h('option', { value: 'all', selected: rule.match === 'all' }, 'ALL'), h('option', { value: 'any', selected: rule.match === 'any' }, 'ANY')), ' of these are true:'));
      }
      box.append(h('ol', { class: 'fb-clauses' }, rule.clauses.map((c, i) => clauseRow(c, i, fields))));
      rule.unreadable.forEach((l) => box.append(h('p', { class: 'fb-problem fb-problem-error' }, `Can't show "${l}" as a condition. Fix it with "Edit as text", or remove it there.`)));
      box.append(h('button', {
        type: 'button',
        class: 'fb-button',
        disabled: !fields.length,
        onclick: () => { rule.clauses.push(newClause(fields)); apply(); },
      }, '+ Add condition'));
    }
    summaryEl.textContent = summaryText();
    box.append(summaryEl, h('div', { class: 'fb-row' }, h('button', {
      type: 'button',
      class: 'fb-link',
      'aria-pressed': String(asText),
      onclick: () => {
        asText = !asText;
        if (!asText) Object.assign(rule, parseRule(row));
        draw();
      },
    }, asText ? 'Back to the rule builder' : 'Edit as text')));
    if (on) box.append(h('p', { class: 'fb-hint' }, 'While hidden, a field is not required, not checked and not sent.'));
  }
  draw();
  return box;
}

function widthGroup(node) {
  if (!node.orderRow) {
    return h('p', { class: 'fb-hint' }, 'This section is not listed in the order tab, so it is shown full width at the end of its parent. Move it to place it.');
  }
  const cols = gridColumns(state.wb, node.parentId);
  const names = {
    2: 'half', 3: 'third', 4: 'quarter',
  };
  const fraction = (n, total) => {
    if (n === total) return ' (full)';
    const ratio = total / n;
    if (Number.isInteger(ratio) && names[ratio]) return ` (${names[ratio]})`;
    if (n * 3 === total * 2) return ' (two thirds)';
    if (n * 4 === total * 3) return ' (three quarters)';
    return '';
  };
  const inherit = { Desktop: 'Same as tablet', Tablet: 'Same as mobile', Mobile: 'Full width' };
  return BREAKPOINTS.map(({ key, span }) => {
    const id = nextId('fb-w');
    const value = text(node.orderRow[span]).toLowerCase();
    const opts = [['', inherit[key]], ['full', 'Full width'],
      ...Array.from({ length: cols[key] }, (_, i) => [String(i + 1), `${i + 1} of ${cols[key]} columns${fraction(i + 1, cols[key])}`])];
    if (value && !opts.some(([v]) => v === value)) opts.push([value, `${value} (more than this grid has)`]);
    return h(
      'div',
      { class: 'fb-field fb-field-width' },
      h('label', { htmlFor: id }, key),
      h('select', {
        id,
        onchange: (e) => { commitCell(node.orderRow, span, e.target.value); },
      }, opts.map(([v, l]) => h('option', { value: v, selected: v === value }, l))),
    );
  });
}

function renderSettings() {
  ui.settings.textContent = '';
  state.typing = false;
  const node = state.tree?.nodes.get(state.selected);
  if (!node) {
    ui.settings.append(h('p', { class: 'fb-hint' }, state.wb ? 'Select a field in the outline or the preview.' : ''));
    return;
  }
  if (node.type === 'broken') {
    ui.settings.append(
      h('h2', { class: 'fb-settings-title' }, 'Problem'),
      h('p', {}, node.problem),
      h('p', { class: 'fb-hint' }, `Order tab row: ${text(node.orderRow?.Container)} · ${text(node.orderRow?.Component)} · ${text(node.orderRow?.ID)}`),
      h('button', { type: 'button', class: 'fb-button', onclick: () => { edit(() => removeNode(state.wb, node.key), { settings: true }); } }, 'Remove this row'),
    );
    return;
  }
  const type = TYPES[node.kind];
  const { row } = node;
  const label = labelOf(node);
  const actions = node.type === 'form' ? [] : [
    h('button', {
      type: 'button',
      class: 'fb-button',
      onclick: () => {
        const key = edit(() => duplicateNode(state.wb, node.key));
        if (!key) return;
        const copy = state.tree.nodes.get(key);
        const form = formNodeOf(copy);
        const copies = [copy, ...descendants(copy)];
        const taken = new Set(descendants(form).filter((n) => !copies.includes(n))
          .map(dataName).filter(Boolean));
        copies.filter((n) => dataName(n)).forEach((n) => {
          const col = n.kind === 'form-options' && text(n.row['API Element Name']) ? 'API Element Name' : TYPES[n.kind].nameCol;
          let name = text(n.row[col]);
          for (let i = 2; taken.has(name); i += 1) name = `${text(n.row[col])}${i}`;
          n.row[col] = name;
          taken.add(name);
        });
        changed();
        select(key);
      },
    }, 'Duplicate'),
    h('button', {
      type: 'button',
      class: 'fb-button fb-danger',
      onclick: () => {
        const what = node.children?.length ? `“${label}” and the ${node.children.length} item(s) inside it` : `“${label}”`;
        const gone = [node, ...descendants(node)];
        const goneKeys = new Set(gone.map((n) => n.key));
        const form = formNodeOf(node);
        const names = [...new Set(gone.map(dataName).filter(Boolean))];
        const users = [...new Set(names.flatMap((n) => dependents(state.tree, form, n)))]
          .filter((u) => !goneKeys.has(u.key));
        const note = users.length
          ? `\n\n${users.length} other ${users.length === 1 ? 'item has a rule' : 'items have rules'} using it (${users.map((u) => `“${labelOf(u)}”`).join(', ')}). Those conditions will be removed.`
          : '';
        if (!window.confirm(`Delete ${what}?${note}`)) return; // eslint-disable-line no-alert
        const parent = node.parentId;
        edit(() => {
          names.forEach((n) => removeReferences(state.tree, form, n));
          removeNode(state.wb, node.key);
        });
        select(keyOf('form-container', parent));
      },
    }, 'Delete'),
  ];
  ui.settings.append(h(
    'div',
    { class: 'fb-settings-head' },
    h('p', { class: 'fb-badge' }, typeOf(node)),
    h('h2', { class: 'fb-settings-title' }, label),
    h('div', { class: 'fb-row' }, actions),
    h('div', { class: 'fb-settings-problems', role: 'status' }),
  ));
  renderNodeProblems();
  const shown = new Set(['ID', 'Parent', 'Logical Operator']);
  const group = (title, body, open = true) => h('details', { class: 'fb-group', open }, h('summary', {}, title), body);
  type.groups.forEach((g, i) => {
    g.fields.forEach((f) => shown.add(f.col));
    if (g.formOnly && node.type !== 'form') return;
    if (g.sectionOnly && node.type === 'form') return;
    const fields = g.fields.filter((f) => !f.when || f.when(row)).map((f) => control(row, f, node));
    if (!fields.length) return;
    ui.settings.append(group(g.title, [g.hint ? h('p', { class: 'fb-hint' }, g.hint) : null, fields], g.open !== false));
    if (i === 0 && node.orderRow !== undefined && node.type !== 'form') ui.settings.append(group('Width', widthGroup(node)));
  });
  const others = columnsOf(state.wb, node.kind).filter((c) => !shown.has(c));
  if (others.length) {
    ui.settings.append(group('Other columns', others.map((c) => control(row, { col: c, label: c, input: 'text' }, node)), false));
  }
  ui.settings.append(h('p', { class: 'fb-hint fb-id' }, `Sheet ID: ${node.id}`));
}

/* ------------------------------------------------------------------------------------ */
/* preview messaging                                                                    */
/* ------------------------------------------------------------------------------------ */

function sendRender() {
  if (!ui?.previewReady || !state.wb) return;
  ui.frame.contentWindow.postMessage({
    type: 'fb-render', workbook: serialize(state.wb), map: renderMap(state.tree), selected: state.selected,
  }, window.location.origin);
}

function sendShowHidden() {
  ui.frame.contentWindow?.postMessage({ type: 'fb-show-hidden', on: state.showHidden }, window.location.origin);
}

window.addEventListener('message', (e) => {
  if (e.origin !== window.location.origin || e.source !== ui?.frame.contentWindow) return;
  const msg = e.data || {};
  if (msg.type === 'fb-ready') {
    ui.previewReady = true;
    sendShowHidden();
    sendRender();
  }
  if (msg.type === 'fb-select' && state.tree?.nodes.has(msg.key)) {
    select(msg.key, { scroll: false });
    app.querySelector('.fb-node-row[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }
  if (msg.type === 'fb-error') status(`Preview error: ${msg.message}`, 'error');
});

/* ------------------------------------------------------------------------------------ */
/* keyboard + leave protection                                                          */
/* ------------------------------------------------------------------------------------ */

document.addEventListener('keydown', (e) => {
  const mod = e.metaKey || e.ctrlKey;
  if (!mod) return;
  const k = e.key.toLowerCase();
  if (k === 's') {
    e.preventDefault();
    save();
  }
  const inField = e.target.closest('input, textarea, select');
  if (inField) return; // text fields keep their own undo
  if (k === 'z' && !e.shiftKey) { e.preventDefault(); restore(state.undo, state.redo); }
  if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); restore(state.redo, state.undo); }
});
document.addEventListener('focusout', () => { state.typing = false; });
window.addEventListener('beforeunload', (e) => { if (isDirty()) e.preventDefault(); });

/* ------------------------------------------------------------------------------------ */
/* start                                                                                */
/* ------------------------------------------------------------------------------------ */

(async function init() {
  buildShell();
  renderToolbar();
  renderOutline();
  renderSettings();
  await connectDA();
  renderToolbar();
  const params = new URLSearchParams(window.location.search);
  if (params.has('new')) { newFormDialog(); return; }
  if (params.get('form') && params.get('page')) setPageFor(normalisePath(params.get('form')), normalisePath(params.get('page')));
  const start = params.get('form') || readStore(RECENT_KEY, [])[0];
  if (!start || !(await load(start))) openDialog();
}());
