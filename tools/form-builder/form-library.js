/* eslint-disable no-use-before-define -- "Add another" on the done screen re-renders */
/*
 * "Forms" — a Document Authoring library plugin for the page editor.
 *
 * The author puts the cursor where the form should go, opens Library → Forms, then either
 *   - New form: name + folder + starter → the sheet is created (same 7-tab format, never
 *     overwriting) and the form block is inserted with the sheet path as a real link, or
 *   - Existing form: pick a sheet → the block is inserted.
 * Then "Open in Form Builder" continues in the builder on that form.
 */
import { fromStarter, setBrand, text } from './model.js';
import {
  blockHtml, builderUrl, client, connect, fileName, isFormWorkbook, loadPreset, normalisePath,
} from './da.js';
import {
  defaultBrand, defaultConfig, loadConfig, presetsFor, startFolder,
} from './config.js';
import { pickFolder } from './folder-picker.js';

const RECENT_KEY = 'form-builder:recent'; // shared with the builder (same origin)
const root = document.getElementById('form-library');
let conn = null;
let da = null;
let config = defaultConfig();

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  Object.entries(props || {}).forEach(([k, v]) => {
    if (v === undefined || v === null || v === false) return;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (['value', 'checked', 'disabled', 'hidden', 'type', 'id', 'name', 'htmlFor', 'required', 'placeholder'].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  });
  kids.flat(Infinity).forEach((c) => {
    if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  });
  return el;
}

/** The page open in the editor (DA passes it in the SDK context), as /folder/page. */
function currentPage() {
  const p = text(conn?.context?.path);
  return p ? normalisePath(p) : '';
}

/** Remember which page uses a form, so the builder's Preview can include it. */
function rememberPage(formPath) {
  const page = currentPage();
  if (!page) return;
  try { localStorage.setItem(`form-builder:page:${conn.org}/${conn.repo}${formPath}`, page); } catch { /* best-effort */ }
}

function remember(path) {
  try {
    const recent = (JSON.parse(localStorage.getItem(RECENT_KEY)) || []).filter((p) => p !== path);
    localStorage.setItem(RECENT_KEY, JSON.stringify([path, ...recent].slice(0, 8)));
  } catch { /* best-effort */ }
}

/** After inserting: confirm, link to the builder, and remind to preview. */
function done(path, created) {
  root.textContent = '';
  root.append(
    h('h1', { class: 'fl-title' }, created ? 'Form created' : 'Form added'),
    h('p', {}, `The form block is in the page, linked to ${path}.json.`),
    h('a', {
      class: 'fb-button fb-primary fl-wide', href: builderUrl(conn, path, currentPage()), target: '_blank', rel: 'noopener',
    }, 'Open in Form Builder'),
    h('p', { class: 'fb-hint' }, created
      ? 'Build it in the Form Builder, then use its Preview button: it previews the form, the sheets it uses and this page.'
      : 'Save the page, then use Preview in the Form Builder (or preview the page) to see the form on the site.'),
    h('div', { class: 'fb-row' }, h('button', { type: 'button', class: 'fb-button', onclick: render }, 'Add another'), h('button', { type: 'button', class: 'fb-button', onclick: () => conn.actions?.closeLibrary?.() }, 'Close')),
  );
}

function insert(path) {
  conn.actions.sendHTML(blockHtml(path));
  remember(path);
  rememberPage(path);
}

function newForm() {
  const message = h('p', { class: 'fb-hint fb-error', role: 'alert' });
  const name = h('input', {
    type: 'text', id: 'fl-name', placeholder: 'e.g. Coach sign-up', required: true, 'aria-describedby': 'fl-file',
  });
  let brand = defaultBrand(config);
  let folderTyped = false;
  const folder = h('input', { type: 'text', id: 'fl-folder', value: startFolder(config, brand) });
  const file = h('p', { class: 'fb-hint', id: 'fl-file' });
  const target = () => `${normalisePath(folder.value)}/${fileName(name.value)}`;
  const update = () => { file.textContent = fileName(name.value) ? `Saved as ${target()}.json` : ''; };
  name.addEventListener('input', update);
  folder.addEventListener('input', () => { folderTyped = true; update(); });
  const starters = h('fieldset', { class: 'fb-starters' });
  const drawStarters = () => {
    starters.textContent = '';
    starters.append(h('legend', {}, 'Start from'), ...presetsFor(config, brand).map((p, i) => h(
      'label',
      { class: 'fb-starter' },
      h('input', {
        type: 'radio', name: 'fl-starter', value: p.id, checked: i === 0,
      }),
      h('span', {}, h('strong', {}, p.label), h('span', { class: 'fb-hint' }, p.description)),
    )));
  };
  drawStarters();
  const brandPicker = config.brands.length ? h('select', {
    id: 'fl-brand',
    onchange: (e) => {
      brand = e.target.value;
      if (!folderTyped) { folder.value = startFolder(config, brand); update(); }
      drawStarters();
    },
  }, h('option', { value: '', selected: !brand }, 'No brand (site styles)'), config.brands.map((b) => h('option', { value: b.id, selected: b.id === brand }, b.label))) : null;
  const browse = h('button', {
    type: 'button',
    class: 'fb-button',
    onclick: async () => {
      const picked = await pickFolder({ start: normalisePath(folder.value || '/'), list: (f) => da.list(f) });
      if (picked) { folder.value = picked; folderTyped = true; update(); }
    },
  }, 'Browse…');
  const button = h('button', { type: 'submit', class: 'fb-button fb-primary fl-wide' }, 'Create and add to page');
  const submit = async (e) => {
    e.preventDefault();
    message.textContent = '';
    if (!fileName(name.value)) { message.textContent = 'Give the form a name.'; name.focus(); return; }
    const path = target();
    button.disabled = true;
    button.textContent = 'Creating…';
    try {
      if (await da.exists(path)) {
        message.textContent = `${path}.json already exists. Choose another name, or add it from "Existing form".`;
        return;
      }
      const presets = presetsFor(config, brand);
      const id = root.querySelector('input[name="fl-starter"]:checked')?.value;
      const preset = presets.find((p) => p.id === id) || presets[0];
      if (!preset) { message.textContent = 'This site has no presets to start from.'; return; }
      const wb = fromStarter(await loadPreset(preset, (p) => da.getSheet(p)), text(name.value));
      setBrand(wb, brand);
      await da.putSheet(path, wb);
      insert(path);
      done(path, true);
    } catch (err) {
      message.textContent = err.message;
    } finally {
      button.disabled = false;
      button.textContent = 'Create and add to page';
    }
  };
  return h(
    'form',
    { class: 'fl-panel', onsubmit: submit },
    h('div', { class: 'fb-field' }, h('label', { htmlFor: 'fl-name' }, 'Form name'), name, file),
    brandPicker ? h('div', { class: 'fb-field' }, h('label', { htmlFor: 'fl-brand' }, 'Brand'), brandPicker) : null,
    starters,
    h('details', { class: 'fl-more' }, h('summary', {}, 'Folder'), h('div', { class: 'fb-field' }, h('label', { htmlFor: 'fl-folder', class: 'fb-visually-hidden' }, 'Folder'), h('div', { class: 'fb-input-browse' }, folder, browse))),
    message,
    button,
  );
}

function existingForm() {
  const list = h('ul', { class: 'fl-list' });
  const message = h('p', { class: 'fb-hint fb-error', role: 'alert' });
  const folder = h('input', { type: 'text', id: 'fl-browse', value: startFolder(config, defaultBrand(config)) });
  const add = async (path, button) => {
    message.textContent = '';
    button.disabled = true;
    try {
      if (!isFormWorkbook(await da.getSheet(path))) {
        message.textContent = `${path}.json is not a form (it has no form-container tab).`;
        return;
      }
      insert(path);
      done(path, false);
    } catch (err) {
      message.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  };
  const browse = async () => {
    list.textContent = '';
    message.textContent = '';
    try {
      const files = (await da.list(normalisePath(folder.value))).filter((i) => i.ext === 'json');
      if (!files.length) list.append(h('li', { class: 'fb-hint' }, 'No sheets in this folder.'));
      files.forEach((f) => {
        const button = h('button', { type: 'button', class: 'fb-button' }, 'Add');
        button.addEventListener('click', () => add(f.path, button));
        list.append(h('li', {}, h('span', { class: 'fl-file' }, f.path.split('/').pop()), button));
      });
    } catch (err) {
      message.textContent = err.message;
    }
  };
  const panel = h(
    'div',
    { class: 'fl-panel' },
    h('form', { class: 'fb-row', onsubmit: (e) => { e.preventDefault(); browse(); } }, h('label', { htmlFor: 'fl-browse', class: 'fb-visually-hidden' }, 'Folder'), folder, h('button', { type: 'submit', class: 'fb-button' }, 'List')),
    message,
    list,
  );
  browse();
  return panel;
}

function render() {
  root.textContent = '';
  const tabs = [['new', 'New form'], ['existing', 'Existing form']];
  const panels = { new: newForm(), existing: null };
  const body = h('div', {}, panels.new);
  const tablist = h('div', { class: 'fl-tabs', role: 'tablist' });
  tabs.forEach(([id, label], i) => {
    const tab = h('button', {
      type: 'button', role: 'tab', class: 'fl-tab', 'aria-selected': String(i === 0), id: `fl-tab-${id}`,
    }, label);
    tab.addEventListener('click', () => {
      tablist.querySelectorAll('[role="tab"]').forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
      panels[id] = panels[id] || (id === 'new' ? newForm() : existingForm());
      body.textContent = '';
      body.append(panels[id]);
    });
    tablist.append(tab);
  });
  root.append(
    h('h1', { class: 'fl-title' }, 'Forms'),
    h('p', { class: 'fb-hint' }, 'Put the cursor where the form should go, then create one or pick an existing form.'),
    tablist,
    body,
  );
}

(async function init() {
  root.append(h('p', { class: 'fb-hint' }, 'Connecting…'));
  conn = await connect();
  if (!conn?.actions?.sendHTML) {
    root.textContent = '';
    root.append(
      h('h1', { class: 'fl-title' }, 'Forms'),
      h('p', {}, 'Open this from the page editor in Document Authoring: Library → Forms.'),
    );
    return;
  }
  da = client(conn);
  config = await loadConfig((p) => da.getSheet(p));
  render();
}());
