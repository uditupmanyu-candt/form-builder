/* eslint-disable no-use-before-define -- the render functions call each other */
/*
 * Form Builder — a visual editor for form-container workbooks (Document Authoring app).
 *
 * One app for the whole organisation (like AEM Scheduler), served from its own site:
 *   https://da.live/app/{org}/form-builder/tools/form-builder?site={site}
 * (add ref=<branch> to try a branch of this app). The Site field (toolbar) switches sites; forms,
 * settings and sample data are read and saved on the chosen site with the author's sign-in
 * (content.js). Outside DA it runs read-only; for development on localhost:
 *   /tools/form-builder.html?site=<name>&content=http://localhost:<port of that site's dev server>
 *
 * Layout: outline (left) · live preview (centre) · type-aware settings (right).
 * Everything edits the workbook in place (see model.js) and Save writes the same sheet format
 * back, so the form-container block and the raw sheet keep working unchanged.
 */
import {
  ADD_GROUPS, ADD_MENU, TYPES, isOn,
} from './schema.js';
import {
  BREAKPOINTS, addNode, brandOf, buildTree, columnsOf, camelCase, duplicateNode, effectiveLayout,
  fromStarter, gridColumns, keyOf, moveNode, nudgeNode, removeNode, renderMap, sameContent,
  serialize, setBrand, setLayout, text, themeOf,
} from './model.js';
import {
  checkRules, dataName, dependents, descendants, formOf, isVisitorName, operatorsFor, parseRule,
  removeReferences, renameField, renameValue, ruleFields, summarise, visitorFields, visitorNamesIn,
  writeRule,
} from './rules.js';
import { loadPersonas } from '../../scripts/visitor/visitor.js';
import {
  brandAssets, loadOrgBrands, mergeHooks, orgSheetUrl, resolveBrand,
} from '../../blocks/form-container/brands/brands.js';
import { NUMBER_OPS } from '../../blocks/form-container/conditions.js';
import { compilePattern } from '../../blocks/form-container/form-utils.js';
import { extractOptions, optionSpec } from '../../blocks/form-container/options.js';
import { parseHeaders } from '../../blocks/form-container/submit.js';
import {
  client, codeSite, connect, contentBackend, fileName, isFormWorkbook, listSites, loadPreset,
  loadStarter, normalisePath, sheetDependencies,
} from './da.js';
import { contentSite, sitePreviewOrigin, useContentSite } from './content.js';
import {
  CONFIG_PATH, DEFAULT_DOB_MIN_AGE, defaultBrand, defaultConfig, loadConfig, parseConfig,
  presetsFor, startFolder, upsertPresetRow,
} from './config.js';
import { pickFolder, pickForms } from './folder-picker.js';
import { pickForm } from './form-picker.js';
import { inlineInclude, sameForm } from '../../blocks/form-container/include.js';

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
  layout: false, // Layout mode: drag / resize items in the preview (AEM layout mode)
  showHidden: false,
  saving: false,
  problems: [], // rule checker results: [{ key, level, message }]
  config: defaultConfig(), // the site's brands, presets and settings (config.js)
  showAllSteps: false, // preview: every wizard step at once
  persona: 'signed-out', // "Preview as": the test persona the preview shows (never a real sign-in)
  personas: {}, // test personas, from content (scripts/visitor/visitor.js loadPersonas)
  brand: { id: '', validators: [], loading: false }, // the open form's brand and its checks
  orgBrands: null, // the organisation's brand sheet (brands.js loadOrgBrands)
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

/**
 * Which site this session works on. Form Builder is one app for the whole organisation (opened
 * from its own site, like AEM Scheduler): ?site=<name> picks the site, else the last one this
 * author used, else the site Document Authoring opened the app from.
 */
const SITE_KEY = 'form-builder:site';
const SITE_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
function chosenSite(fallback) {
  const fromUrl = text(new URLSearchParams(window.location.search).get('site')).toLowerCase();
  if (SITE_NAME.test(fromUrl)) return fromUrl;
  let last = '';
  try { last = text(localStorage.getItem(SITE_KEY)); } catch { /* storage blocked */ }
  if (SITE_NAME.test(last) && fallback === codeSite()) return last;
  return fallback;
}

async function connectDA() {
  const conn = await connect();
  if (!conn) {
    // not inside Document Authoring: read-only, on ?site= (its preview) or this site
    const params = new URLSearchParams(window.location.search);
    const site = chosenSite(codeSite());
    const org = text(window.location.hostname.split('--')[2]?.split('.')[0]);
    if (site && org && site !== codeSite()) {
      Object.assign(state, { org, repo: site });
      useContentSite({ org, site });
    } else if (/^(localhost|127\.0\.0\.1)$/.test(window.location.hostname) && params.get('content')) {
      // development: ?site=<name>&content=http://localhost:<port> (a local dev server of that site)
      Object.assign(state, { org: 'local', repo: site || 'local' });
      useContentSite({
        org: 'local', site: site || 'local', base: params.get('content'), dev: true,
      });
    }
    return;
  }
  const site = chosenSite(conn.repo);
  const backend = site === conn.repo
    ? conn.backend : await contentBackend({ org: conn.org, repo: site, token: conn.token });
  const contentRef = text(new URLSearchParams(window.location.search).get('siteref')) || 'main';
  const da = client({
    ...conn, repo: site, backend, contentRef,
  });
  Object.assign(state, {
    mode: 'da', org: conn.org, repo: site, appSite: conn.repo, da, token: conn.token,
  });
  try { localStorage.setItem(SITE_KEY, site); } catch { /* storage blocked */ }
  if (site !== codeSite()) {
    useContentSite({
      org: conn.org, site, ref: contentRef, base: da.base, token: conn.token,
    });
  }
  listSites(conn.org, conn.token).then((sites) => { state.sites = sites; renderToolbar(); });
}

/** The Site field (toolbar): which of the organisation's sites this session works on. */
function siteField() {
  if (!state.repo) return null;
  const id = nextId('fb-site');
  const sites = [...new Set([state.repo, ...(state.sites || [])])]
    .filter((s) => s !== state.appSite || s === state.repo);
  return h(
    'span',
    { class: 'fb-site' },
    h('label', { htmlFor: id }, 'Site'),
    h('select', {
      id,
      title: `Forms, settings and sample data come from ${state.org}/${state.repo}`,
      onchange: (e) => {
        const site = e.target.value;
        if (site === state.repo) return;
        // eslint-disable-next-line no-alert
        if (isDirty() && !window.confirm('Switch site? Changes you haven\'t saved will be lost.')) {
          e.target.value = state.repo;
          return;
        }
        const params = new URLSearchParams(window.location.search);
        params.set('site', site);
        ['form', 'page', 'new'].forEach((k) => params.delete(k));
        window.location.search = params.toString();
      },
    }, sites.map((s) => h('option', { value: s, selected: s === state.repo }, s))),
  );
}

/** Any sheet (form, config, preset): from Document Authoring, else read-only from this site. */
async function readSheet(path) {
  if (state.mode === 'da') return state.da.getSheet(path);
  const resp = await fetch(`${path}.json`, { cache: 'no-store' });
  if (!resp.ok) throw new Error(resp.status === 404 ? 'No sheet at this path.' : `Could not load the sheet (${resp.status}).`);
  return resp.json();
}

async function fetchSheet(path) {
  const json = await readSheet(path);
  if (!isFormWorkbook(json)) throw new Error('This sheet has no form-container tab, so it is not a form.');
  return json;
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
/** A dropdown's sheet, read the way the field reads it (its paths), keyed by sheet + paths. */
function loadSource(key, url, spec) {
  if (!url || sourceOptions.has(key)) return;
  sourceOptions.set(key, null);
  fetch(url).then((r) => (r.ok ? r.json() : null)).then((json) => {
    sourceOptions.set(key, json ? extractOptions(json, spec) : []);
    runChecks();
    renderOutline();
    renderSettings();
  }).catch(() => sourceOptions.set(key, []));
}

/**
 * The open form's brand and theme, as the org sheet defines them (blocks/form-container/brands):
 * the themes to offer in the top bar, and the brand checks (validators) its files have.
 * Reloaded when either changes.
 */
function refreshBrand() {
  const raw = state.wb ? brandOf(state.wb) : '';
  const rawTheme = state.wb ? themeOf(state.wb) : '';
  const sig = `${raw}|${rawTheme}`;
  if (sig === state.brand.sig) return;
  state.brand = {
    ...state.brand, sig, validators: [], loading: true,
  };
  loadOrgBrands().then(async (org) => {
    if (state.brand.sig !== sig) return;
    const want = resolveBrand(org, raw, rawTheme);
    const def = org.brands.get(want.brand);
    state.orgBrands = org;
    if (!def) {
      Object.assign(state.brand, {
        ...want, id: '', themes: [], loading: false,
      });
      runChecks();
      renderBrandPicker();
      return;
    }
    const files = brandAssets(def, want.theme);
    const hooksOf = (src) => import(src).then((m) => m.default || {}).catch(() => ({}));
    const mods = await Promise.all(files.js.map(hooksOf));
    if (state.brand.sig !== sig) return;
    Object.assign(state.brand, {
      ...want,
      id: want.brand,
      def,
      themes: def.themes,
      theme: files.theme,
      validators: Object.keys(mergeHooks(mods).validators || {}),
      loading: false,
    });
    runChecks();
    renderOutline();
    renderSettings();
    renderBrandPicker();
  });
}

/**
 * The brands authors can pick: the org sheet's brands, limited to the site sheet's brands tab
 * when it lists any (old ids mapped); the org's default brand is always offered, first.
 */
function brandChoices() {
  const org = state.orgBrands;
  if (!org) return [];
  const real = (id) => (org.brands.has(id) ? id : org.aliases.get(id)?.brand || '');
  const allowed = state.config.brands.length
    ? new Set(state.config.brands.map((b) => real(b.id)).filter(Boolean)) : null;
  const ids = [...org.brands.keys()]
    .filter((id) => id === org.defaultBrand || !allowed || allowed.has(id))
    .sort((a, b) => (a === org.defaultBrand ? -1 : 0) - (b === org.defaultBrand ? -1 : 0));
  return ids.map((id) => [id, org.brands.get(id).label]);
}

/** Brand + Theme pickers (top bar, next to Layout): the look of every form in this sheet. */
function topBrandPicker() {
  ui.brandBox = h('span', { class: 'fb-brand-picker' });
  renderBrandPicker();
  return ui.brandBox;
}

function renderBrandPicker() {
  const box = ui?.brandBox;
  if (!box) return;
  box.textContent = '';
  if (!state.wb) return;
  const b = state.brand;
  const brandId = nextId('fb-brand');
  const themeId = nextId('fb-theme');
  const brands = brandChoices();
  if (b.unknown) brands.push([`unknown:${b.asked}`, `${b.asked} (not in the code: Default look)`]);
  const current = b.unknown ? `unknown:${b.asked}` : b.id;
  const themes = b.themes?.length ? b.themes : [{ id: b.theme || '', label: '…' }];
  box.append(
    h('label', { htmlFor: brandId }, 'Brand'),
    h('select', {
      id: brandId,
      title: b.def?.description || '',
      onchange: (e) => {
        if (e.target.value.startsWith('unknown:')) return;
        edit(() => { setBrand(state.wb, e.target.value, ''); return true; }, { settings: true });
        renderBrandPicker();
      },
    }, brands.map(([v, l]) => h('option', { value: v, selected: v === current }, l))),
    h('label', { htmlFor: themeId }, 'Theme'),
    h('select', {
      id: themeId,
      disabled: b.loading && !b.themes?.length,
      title: themes.find((t) => t.id === b.theme)?.description || '',
      onchange: (e) => {
        // an old value (e.g. Brand = usta-wizard) is written out as brand + theme
        edit(() => { setBrand(state.wb, b.id, e.target.value); return true; }, { settings: true });
        renderBrandPicker();
      },
    }, themes.map((t) => h('option', { value: t.id, selected: t.id === b.theme }, t.label))),
  );
}

/** Sub-forms: whether each Source is a readable form ('ok' | 'missing' | 'not-form' | null). */
const includeStatus = new Map();
function loadInclude(source) {
  const path = normalisePath(source);
  if (!text(source) || includeStatus.has(path)) return;
  includeStatus.set(path, null);
  readSheet(path)
    .then((json) => includeStatus.set(path, isFormWorkbook(json) ? 'ok' : 'not-form'))
    .catch(() => includeStatus.set(path, 'missing'))
    .finally(() => { runChecks(); renderOutline(); renderNodeProblems(); });
}

function includeProblems() {
  const problems = [];
  state.tree.nodes.forEach((n) => {
    if (n.kind !== 'form-include' || !n.row) return;
    const source = text(n.row.Source);
    if (!source) { problems.push({ key: n.key, level: 'error', message: 'Pick the form to show here.' }); return; }
    if (state.path && sameForm(source, state.path)) {
      problems.push({ key: n.key, level: 'error', message: 'A form can\'t include itself.' });
      return;
    }
    loadInclude(source);
    const st = includeStatus.get(normalisePath(source));
    if (st === 'missing') problems.push({ key: n.key, level: 'error', message: `No form at ${normalisePath(source)}.json (or it isn't published to the preview yet).` });
    if (st === 'not-form') problems.push({ key: n.key, level: 'error', message: `${normalisePath(source)}.json is a sheet, but not a form.` });
  });
  return problems;
}

/** Brand problems: unknown brand, a brand without code, a check the brand doesn't have. */
function brandProblems() {
  const problems = [];
  const form = state.tree.forms[0];
  const {
    id, validators, loading, unknown, asked, themes,
  } = state.brand;
  const org = state.orgBrands;
  if (form && org && !org.found) {
    problems.push({
      key: form.key,
      level: 'warn',
      message: `The organisation's brand sheet (${orgSheetUrl()}) can't be read, so forms show the block's own look.`,
    });
  } else if (form && unknown) {
    problems.push({
      key: form.key,
      level: 'warn',
      message: `There is no brand "${asked}" in the organisation's brand sheet: the form shows the default brand. Pick a brand above the preview.`,
    });
  } else if (form && org && id && id !== org.defaultBrand && state.config.brands.length
    && !state.config.brands.some((c) => (org.brands.has(c.id)
      ? c.id : org.aliases.get(c.id)?.brand) === id)) {
    problems.push({ key: form.key, level: 'warn', message: `The brand "${id}" is not in this site's settings, so authors can't pick it.` });
  }
  const askedTheme = state.wb ? themeOf(state.wb) : '';
  const noTheme = askedTheme && !loading && themes?.length
    && !themes.some((t) => t.id === askedTheme);
  if (form && noTheme) {
    problems.push({ key: form.key, level: 'warn', message: `The brand "${id}" has no theme "${askedTheme}": the form uses its first theme.` });
  }
  state.tree.nodes.forEach((n) => {
    const check = text(n.row?.Validator);
    if (!check || loading) return;
    if (!validators.includes(check)) {
      problems.push({ key: n.key, level: 'warn', message: id ? `The brand "${id}" has no check called "${check}": it is ignored.` : `"${check}" is a brand check, but this form has no brand: it is ignored.` });
    }
  });
  return problems;
}

function runChecks() {
  if (!state.tree) { state.problems = []; return; }
  const sources = new Map();
  state.tree.nodes.forEach((n) => {
    if (n.kind === 'form-dropdown' && n.row && /^(datasource|sheet)$/i.test(n.row.Source)) {
      const spec = optionSpec(n.row);
      const key = [spec.url, spec.itemsPath, spec.labelPath, spec.valuePath].join('|');
      loadSource(key, spec.url, spec);
      sources.set(dataName(n), key);
    }
  });
  const optionsFor = (name) => sourceOptions.get(sources.get(name)) || null;
  const apis = state.config.fromSheet ? state.config.apis : null;
  state.problems = [
    ...checkRules(state.tree, { optionsFor, apis }), ...brandProblems(), ...includeProblems(),
    ...patternProblems(), ...optionProblems(), ...sendProblems(),
  ];
}

/** How a form is sent: secret-looking headers, a robot check without key, files and GET. */
function sendProblems() {
  const problems = [];
  state.tree.forms.forEach((form) => {
    const { row } = form;
    if (!row) return;
    const add = (message, level = 'warn') => problems.push({ key: form.key, level, message });
    parseHeaders(row['Request Headers']).refused.forEach((name) => add(`The header "${name}" is not sent: secrets (and headers the browser sets) don't belong in a form.`));
    const captcha = text(row.Captcha).toLowerCase();
    if (captcha && state.config.fromSheet && !state.config.settings.captchaKeys?.[captcha]) {
      add(`The robot check needs ${captcha}-site-key in the site settings: until then the form can't be sent.`);
    }
    const anyone = /^(false|no|0|off)$/i.test(text(row['Requires Sign-in']));
    const service = ['Email To', 'Sheet', 'Webhook'].some((c) => text(row[c]));
    if (anyone && !captcha && (text(row['Data Submission Endpoint']) || service)) {
      add('Anyone can send this form: add a robot check (Captcha) so it can\'t be flooded with spam.');
    }
    const files = descendants(form).filter((n) => n.kind === 'form-file' && n.row);
    if (files.length && /^get$/i.test(text(row['Submit HTTP method']))) add('Files can\'t be sent with GET: use POST or PUT.', 'error');

    /* Also send to (the submit service) */
    if (!service) return;
    const address = text(row['Submit Service']) || state.config.settings.submitService;
    if (!address && state.config.fromSheet) add('"Also send to" needs the submit service: set submit-service in the site settings (or the address here). Until then the form can\'t be sent.', 'error');
    else if (text(row['Submit Service']) && !/^https:\/\/[^\s/]+/i.test(text(row['Submit Service']))) add('The submit service address must start with https://.', 'error');
    const badEmails = text(row['Email To']).split(/[\s,;]+/).filter(Boolean)
      .filter((a) => !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(a));
    if (badEmails.length) add(`Not an email address: ${badEmails.join(', ')}.`, 'error');
    if (text(row['Email Copy To Field']) && !captcha) add('A copy to the visitor is only sent on a form with a robot check (Captcha).');
    if (text(row.Sheet) && !/^\/[a-z0-9][a-z0-9/_-]*$/i.test(text(row.Sheet))) add('The sheet must be a path in this site, like /forms/submissions/contact (no .json).', 'error');
    if (text(row.Webhook) && !/^https:\/\/[^\s/]+/i.test(text(row.Webhook))) add('The webhook must be an https:// address.', 'error');
    // I/O Runtime: 1 MB per request, files included
    const several = (n) => /^(true|yes|x|1)$/i.test(text(n.row.Multiple));
    const totalMb = files.reduce((sum, n) => {
      const each = Number(text(n.row['Max Size'])) || Infinity; // blank = no limit
      const count = several(n) ? Math.max(1, Number.parseInt(text(n.row['Max Files']), 10) || 1) : 1;
      return sum + each * count;
    }, 0);
    if (totalMb > 1) add('The submit service takes at most 1 MB per form, files included: set each file upload\'s Max Size (and Max Files) so they add up to 1 MB or less.');
  });
  return problems;
}

/** Option lists and lookups that can't work: an unknown list, a store: field that isn't there. */
function optionProblems() {
  const problems = [];
  const names = new Set([...state.tree.nodes.values()]
    .filter((n) => n.row && dataName(n)).map(dataName));
  const lists = state.config.lists || [];
  state.tree.nodes.forEach((n) => {
    if (!n.row || !['form-dropdown', 'form-options', 'form-lookup'].includes(n.kind)) return;
    const add = (message, level = 'warn') => problems.push({ key: n.key, level, message });
    if (n.kind !== 'form-lookup' && /^list$/i.test(text(n.row.Source))) {
      const id = text(n.row.List);
      if (!id) add('Options come from a registered list, but no list is picked.');
      else if (state.config.fromSheet
        && !lists.some((l) => l.id.toLowerCase() === id.toLowerCase())) {
        add(`There is no list "${id}" in the lists tab of the site settings: the static options are used.`);
      }
    }
    if (n.kind === 'form-lookup' && !text(n.row.Endpoint)) add('This lookup has no API path to search.');
    String(n.row['Request Params'] || '').split('\n').forEach((line) => {
      const field = line.match(/=\s*store:\s*(.+)$/)?.[1]?.trim();
      if (field && !names.has(field)) add(`"Ask for" reads the answer "${field}", but no field is saved as "${field}".`);
    });
  });
  return problems;
}

/** Text fields whose Pattern can't be read: the form ignores it, so any value passes. */
function patternProblems() {
  const problems = [];
  state.tree.nodes.forEach((n) => {
    if (n.kind !== 'form-text' || !text(n.row?.Pattern)) return;
    compilePattern(n.row.Pattern, (reason) => problems.push({
      key: n.key,
      level: 'warn',
      message: `The "Must match" expression can't be read (${reason}), so the form ignores it and accepts any value here.`,
    }));
  });
  return problems;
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
  refreshBrand();
  runChecks();
  if (!state.tree.nodes.has(state.selected)) state.selected = '';
  renderOutline();
  if (settings) renderSettings();
  else renderNodeProblems();
  renderToolbar();
  renderLayoutBar();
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
      onclick: () => {
        state.device = d; fitPreview(); renderPreviewBar(); sendLayout(); renderLayoutBar();
      },
    }, d)), h('button', {
      type: 'button',
      class: 'fb-device fb-layout-toggle',
      'aria-pressed': String(state.layout),
      title: 'Drag items to move them, drag their edges to resize them (for the device shown)',
      onclick: (e) => {
        state.layout = !state.layout;
        e.currentTarget.setAttribute('aria-pressed', String(state.layout));
        sendLayout();
        renderLayoutBar();
      },
    }, 'Layout'), topBrandPicker(), h('label', { class: 'fb-check' }, h('input', {
      type: 'checkbox',
      checked: state.showHidden,
      onchange: (e) => { state.showHidden = e.target.checked; sendShowHidden(); },
    }), 'Show hidden fields'), stepSwitcher(), personaPicker()),
    ui.layoutBar = h('div', {
      class: 'fb-layout-bar', role: 'toolbar', 'aria-label': 'Layout of the selected item', hidden: true,
    }),
    ui.stage,
  );
  app.append(ui.toolbar, ui.banner, h('div', { class: 'fb-panes' }, ui.outline, previewPane, ui.settings));
  new ResizeObserver(fitPreview).observe(ui.stage);
}

/** The wizard step switcher (◀ Step 2 of 4 ▶): filled from the preview's fb-steps message. */
function stepSwitcher() {
  ui.steps = h('span', {
    class: 'fb-steps', hidden: true, role: 'group', 'aria-label': 'Wizard steps in the preview',
  });
  return ui.steps;
}

function renderSteps(wizards) {
  const box = ui.steps;
  box.textContent = '';
  const w = (wizards || [])[0];
  if (!w || !w.count) { box.hidden = true; return; }
  box.hidden = false;
  const go = (index) => ui.frame.contentWindow?.postMessage({ type: 'fb-goto-step', wizard: w.id, index }, window.location.origin);
  const id = nextId('fb-step');
  const options = w.titles.map((t, i) => [String(i), `Step ${i + 1} of ${w.count}${t ? `: ${t}` : ''}`]);
  if (w.hasResult) options.push(['-1', 'Closing screen']);
  box.append(
    h('button', {
      type: 'button', class: 'fb-icon', 'aria-label': 'Previous step', disabled: w.index <= 0, onclick: () => go(w.index - 1),
    }, '◀'),
    h('label', { htmlFor: id, class: 'fb-visually-hidden' }, 'Wizard step'),
    h('select', { id, onchange: (e) => go(Number(e.target.value)) }, options.map(([v, l]) => h('option', { value: v, selected: Number(v) === w.index }, l))),
    h('button', {
      type: 'button', class: 'fb-icon', 'aria-label': 'Next step', disabled: w.index < 0 || w.index >= w.count - 1, onclick: () => go(w.index + 1),
    }, '▶'),
    h('label', { class: 'fb-check' }, h('input', {
      type: 'checkbox',
      checked: state.showAllSteps,
      onchange: (e) => {
        state.showAllSteps = e.target.checked;
        ui.frame.contentWindow?.postMessage({ type: 'fb-show-all-steps', on: state.showAllSteps }, window.location.origin);
      },
    }), 'Show all steps'),
  );
}

/** "Preview as": which test persona the preview shows (visitor.* rules, leave out, steps). */
function personaPicker() {
  const id = nextId('fb-persona');
  ui.persona = h('select', {
    id,
    onchange: (e) => { state.persona = e.target.value; sendPersona(); },
  });
  fillPersonas();
  return h('span', { class: 'fb-persona' }, h('label', { htmlFor: id }, 'Preview as'), ui.persona);
}

function fillPersonas() {
  if (!ui?.persona) return;
  const entries = Object.entries(state.personas);
  ui.persona.textContent = '';
  (entries.length ? entries : [['signed-out', { label: 'Signed out' }]]).forEach(([value, p]) => {
    ui.persona.append(h('option', { value, selected: value === state.persona }, p.label));
  });
}

/**
 * The preview reads the chosen site's content (and shows it with that site's styles). Sent when
 * the preview is ready AND before every render, but only when it changed: inside Document
 * Authoring the preview can be ready before the site is known, and a preview that never got the
 * site reads form-builder's own content (no personas there, so every "Preview as" was Signed out).
 */
function sendContentSite() {
  const site = contentSite();
  const key = JSON.stringify(site);
  if (ui.sentSite === key) return;
  ui.sentSite = key;
  ui.frame.contentWindow?.postMessage({ type: 'fb-content', site }, window.location.origin);
}

function sendPersona() {
  ui.frame.contentWindow?.postMessage({ type: 'fb-persona', name: state.persona }, window.location.origin);
}

function renderPreviewBar() {
  app.querySelectorAll('.fb-device[data-device]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.device === state.device)));
}

let lastFit = '';
function fitPreview() {
  if (!ui) return;
  const width = DEVICES[state.device];
  const box = ui.stage.getBoundingClientRect();
  if (box.width < 50 || box.height < 50) return;
  const scale = Math.min(1, (box.width - 24) / width);
  const height = Math.max(200, Math.floor((box.height - 24) / scale));
  const left = Math.max(12, Math.floor((box.width - width * scale) / 2));
  const fit = `${width}|${height}|${scale.toFixed(4)}|${left}`;
  if (fit === lastFit) return; // nothing changed: don't touch the frame (no resize loop)
  lastFit = fit;
  Object.assign(ui.frame.style, {
    width: `${width}px`,
    height: `${height}px`,
    left: `${left}px`,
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
    siteField(),
    h('button', {
      type: 'button', class: 'fb-button', onclick: newFormDialog, title: 'Start a new form from a starter',
    }, '+ New form'),
    h('button', {
      type: 'button', class: 'fb-button', onclick: openDialog, title: 'Browse the site\'s forms and open one',
    }, 'Open a form'),
    state.path ? h('span', { class: 'fb-path', title: 'The open form' }, `${state.path}.json`) : null,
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
      class: 'fb-button',
      disabled: state.mode !== 'da' || !state.wb || state.saving,
      onclick: presetDialog,
      title: state.mode === 'da' ? 'Offer a copy of this form under "Start from"' : 'Open the builder from Document Authoring to save presets',
    }, 'Save as preset'),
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
  refreshBrand();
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

/** "Browse…" next to a folder input: opens the folder picker and writes the choice back. */
function folderBrowseButton(input, onPicked = () => {}) {
  const canBrowse = state.mode === 'da';
  return h('button', {
    type: 'button',
    class: 'fb-button',
    disabled: !canBrowse,
    title: canBrowse ? 'Browse the site\'s folders' : 'Browsing works when the builder is opened from Document Authoring',
    'aria-label': `Browse for a folder (now ${input.value || 'none'})`,
    onclick: async (e) => {
      const picked = await pickFolder({ start: normalisePath(input.value || '/'), list: (f) => state.da.list(f) });
      if (picked) {
        input.value = picked;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        onPicked(picked);
      }
      e.target.focus();
    },
  }, 'Browse…');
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
  const { config } = state;
  let brand = keep ? brandOf(state.wb) : defaultBrand(config);
  let folderTyped = keep && state.isNew;
  const folder = h('input', {
    type: 'text', id: 'fb-new-folder', value: folderTyped ? state.path.replace(/\/[^/]*$/, '') : startFolder(config, brand),
  });
  const file = h('p', { class: 'fb-hint', id: 'fb-new-file' });
  const message = h('p', { class: 'fb-hint fb-error', role: 'alert' });
  const target = () => `${normalisePath(folder.value)}/${fileName(name.value)}`;
  const update = () => { file.textContent = fileName(name.value) ? `Saved as ${target()}.json` : 'Type a name to see where it is saved.'; };
  name.addEventListener('input', update);
  folder.addEventListener('input', () => { folderTyped = true; update(); });
  update();
  const browseButton = folderBrowseButton(folder, update);
  const starters = h('fieldset', { class: 'fb-starters' });
  const drawStarters = () => {
    const presets = presetsFor(config, brand);
    starters.textContent = '';
    starters.append(h('legend', {}, 'Start from'), ...presets.map((p, i) => h(
      'label',
      { class: 'fb-starter' },
      h('input', {
        type: 'radio', name: 'fb-starter', value: p.id, checked: i === 0,
      }),
      h('span', {}, h('strong', {}, p.label), h('span', { class: 'fb-hint' }, p.description || (p.source.startsWith('/') ? `Copy of ${p.source}` : ''))),
    )));
    if (!presets.length) starters.append(h('p', { class: 'fb-hint' }, 'This site has no presets for this brand: ask an admin to add one to the site settings.'));
  };
  drawStarters();
  const brandPicker = config.brands.length ? h('select', {
    id: 'fb-new-brand',
    onchange: (e) => {
      brand = e.target.value;
      if (!folderTyped) { folder.value = startFolder(config, brand); update(); }
      drawStarters();
    },
  }, h('option', { value: '', selected: !brand }, 'No brand (site styles)'), config.brands.map((b) => h('option', { value: b.id, selected: b.id === brand }, b.label))) : null;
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
      const presets = presetsFor(config, brand);
      const presetId = dialog.querySelector('input[name="fb-starter"]:checked')?.value;
      const preset = presets.find((p) => p.id === presetId) || presets[0];
      const wb = fromStarter(preset ? await loadPreset(preset, readSheet) : await loadStarter('blank'), text(name.value));
      setBrand(wb, brand);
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
    brandPicker && !keep ? h('div', { class: 'fb-field' }, h('label', { htmlFor: 'fb-new-brand' }, 'Brand'), brandPicker) : null,
    h('div', { class: 'fb-field' }, h('label', { htmlFor: 'fb-new-folder' }, 'Folder'), h('div', { class: 'fb-input-browse' }, folder, browseButton)),
    keep ? null : starters,
    message,
    keep ? null : h('p', {}, h('button', {
      type: 'button', class: 'fb-link', onclick: () => { close(); wizardFromFormsDialog(); },
    }, 'Or combine existing forms into one wizard…')),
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

const SEND_COLUMNS = ['Submit HTTP method', 'Data Submission Endpoint', 'API Base', 'Auth Token Key',
  'Sign-in Message', 'Sign-in URL'];

/**
 * New wizard from forms: each picked form becomes a step (a sub-form, so later edits to it show
 * up in the wizard), their own buttons are left out, and one Finish button ends the wizard.
 * The author picks which form's endpoint the wizard saves to.
 */
function wizardFromFormsDialog() {
  const { dialog, close } = dialogShell('New wizard from forms');
  const { config } = state;
  const brand = defaultBrand(config);
  const name = h('input', {
    type: 'text', id: 'fb-wz-name', placeholder: 'e.g. Coach onboarding', required: true,
  });
  const folder = h('input', { type: 'text', id: 'fb-wz-folder', value: startFolder(config, brand) });
  const message = h('p', { class: 'fb-hint fb-error', role: 'alert' });
  const list = h('ol', { class: 'fb-wz-list' });
  const sends = h('fieldset', { class: 'fb-field', hidden: true }, h('legend', {}, 'Save the answers to'));
  const byPath = new Map(); // path → { title, row (form row) }
  const paths = [];
  const typed = h('input', { type: 'text', id: 'fb-wz-add', placeholder: '/forms/step-one' });

  const drawSends = () => {
    sends.querySelectorAll('label, p').forEach((el) => el.remove());
    const options = paths.map((p) => ({ p, row: byPath.get(p)?.row }))
      .filter(({ row }) => text(row?.['Data Submission Endpoint']));
    sends.hidden = false;
    sends.append(h('label', { class: 'fb-check' }, h('input', {
      type: 'radio', name: 'fb-wz-send', value: '', checked: true,
    }), 'Nowhere yet (set it up later in the form settings)'));
    options.forEach(({ p, row }) => sends.append(h('label', { class: 'fb-check' }, h('input', {
      type: 'radio', name: 'fb-wz-send', value: p,
    }), `${byPath.get(p).title}: ${text(row['Submit HTTP method']) || 'POST'} ${text(row['API Base'])}${text(row['Data Submission Endpoint'])}`)));
    if (!options.length && paths.length) sends.append(h('p', { class: 'fb-hint' }, 'None of these forms saves anywhere yet.'));
  };
  const draw = () => {
    list.textContent = '';
    if (!paths.length) list.append(h('li', { class: 'fb-hint' }, 'No forms yet: add two or more. Each one becomes a step.'));
    paths.forEach((p, i) => {
      const move = (d) => {
        const j = i + d;
        if (j < 0 || j >= paths.length) return;
        [paths[i], paths[j]] = [paths[j], paths[i]];
        draw();
      };
      list.append(h(
        'li',
        { class: 'fb-option' },
        h('span', {}, h('strong', {}, `Step ${i + 1}: `), byPath.get(p)?.title || p, h('span', { class: 'fb-hint' }, ` ${p}`)),
        h('button', {
          type: 'button', class: 'fb-icon', 'aria-label': `Move ${p} up`, onclick: () => move(-1),
        }, '↑'),
        h('button', {
          type: 'button', class: 'fb-icon', 'aria-label': `Move ${p} down`, onclick: () => move(1),
        }, '↓'),
        h('button', {
          type: 'button', class: 'fb-icon', 'aria-label': `Remove ${p}`, onclick: () => { paths.splice(i, 1); draw(); },
        }, '×'),
      ));
    });
    drawSends();
  };
  const add = async (list2) => {
    message.textContent = '';
    await Promise.all(list2.map(async (raw) => {
      const p = normalisePath(raw);
      if (paths.includes(p)) return;
      try {
        const json = await fetchSheet(p);
        const top = buildTree(json).forms[0];
        byPath.set(p, { title: text(top?.row.Title) || text(top?.row['Aria Label']) || p.split('/').pop(), row: top?.row || {} });
        paths.push(p);
      } catch (e) {
        message.textContent = `${p}: ${e.message}`;
      }
    }));
    draw();
  };
  draw();
  const browse = h('button', {
    type: 'button',
    class: 'fb-button',
    disabled: state.mode !== 'da',
    title: state.mode === 'da' ? 'Pick forms' : 'Browsing works when the builder is opened from Document Authoring',
    onclick: async () => {
      const picked = await pickForms({ start: normalisePath(folder.value || '/'), list: (f) => state.da.list(f), title: 'Choose the forms (each becomes a step)' });
      if (picked) add(picked);
    },
  }, 'Add forms…');
  const create = async (e) => {
    e.preventDefault();
    message.textContent = '';
    if (!fileName(name.value)) { message.textContent = 'Give the wizard a name.'; name.focus(); return; }
    if (paths.length < 2) { message.textContent = 'Add at least two forms.'; return; }
    const path = `${normalisePath(folder.value)}/${fileName(name.value)}`;
    try {
      if (state.mode === 'da' && await state.da.exists(path)) { message.textContent = `${path}.json already exists.`; return; }
      // eslint-disable-next-line no-alert
      if (isDirty() && !window.confirm('Discard your unsaved changes?')) return;
      const wb = fromStarter(await loadStarter('blank'), text(name.value));
      setBrand(wb, brand);
      const formRow = buildTree(wb).forms[0].row;
      Object.assign(formRow, {
        Title: text(name.value), Display: 'wizard', Progress: 'counter', 'Step Label': 'Step',
      });
      const sendFrom = dialog.querySelector('input[name="fb-wz-send"]:checked')?.value;
      if (sendFrom) SEND_COLUMNS.forEach((c) => { formRow[c] = byPath.get(sendFrom).row[c] ?? ''; });
      const formId = text(formRow.ID);
      paths.forEach((p) => addNode(wb, 'form-include', formId, {
        Title: byPath.get(p).title, Source: `${p}.json`, 'Without Buttons': 'true',
      }, { columns: TYPES['form-include'].columns }));
      addNode(wb, 'form-button', formId, { Title: 'Finish', Type: 'submit', 'Submit Title': 'Thank you' }, { columns: TYPES['form-button'].columns });
      show(path, wb, { isNew: true });
      status(state.mode === 'da' ? 'New wizard: press "Create form" to save it.' : READ_ONLY);
      close();
    } catch (err) {
      message.textContent = err.message;
    }
  };
  dialog.append(h(
    'form',
    { onsubmit: create },
    h('div', { class: 'fb-field' }, h('label', { htmlFor: 'fb-wz-name' }, 'Wizard name'), name),
    h('div', { class: 'fb-field' }, h('label', { htmlFor: 'fb-wz-folder' }, 'Folder'), h('div', { class: 'fb-input-browse' }, folder, folderBrowseButton(folder))),
    h('h3', {}, 'Steps'),
    list,
    h('div', { class: 'fb-row' }, browse, h('label', { htmlFor: 'fb-wz-add', class: 'fb-visually-hidden' }, 'Add a form by path'), typed, h('button', {
      type: 'button', class: 'fb-button', onclick: () => { if (text(typed.value)) { add([typed.value]); typed.value = ''; } },
    }, 'Add')),
    sends,
    h('p', { class: 'fb-hint' }, 'Each form stays its own sheet: later changes to it show up in the wizard. Their own buttons are left out; the wizard ends with one Finish button.'),
    message,
    h('div', { class: 'fb-dialog-actions' }, h('button', { type: 'button', class: 'fb-button', onclick: close }, 'Cancel'), h('button', { type: 'submit', class: 'fb-button fb-primary' }, 'Create wizard')),
  ));
  document.body.append(dialog);
  dialog.showModal();
  name.focus();
}

/**
 * Save as preset: copy the open form into the presets folder and add (or update) its row in the
 * site settings sheet, so it shows under "Start from". Writes only when the author presses Save.
 */
function presetDialog() {
  const { dialog, close } = dialogShell('Save as preset');
  const { config } = state;
  const formTitle = text(state.tree?.forms[0]?.row.Title) || text(state.tree?.forms[0]?.row['Aria Label']);
  const label = h('input', {
    type: 'text', id: 'fb-preset-label', value: formTitle, required: true, 'aria-describedby': 'fb-preset-file',
  });
  const description = h('input', { type: 'text', id: 'fb-preset-desc', placeholder: 'Shown under the name in "Start from"' });
  const folder = h('input', {
    type: 'text', id: 'fb-preset-folder', value: config.settings.presetsFolder || `${config.settings.defaultFolder}/presets`,
  });
  const file = h('p', { class: 'fb-hint', id: 'fb-preset-file' });
  const message = h('p', { class: 'fb-hint fb-error', role: 'alert' });
  const target = () => `${normalisePath(folder.value)}/${fileName(label.value)}`;
  const update = () => { file.textContent = fileName(label.value) ? `Copy saved as ${target()}.json` : 'Give the preset a name.'; };
  label.addEventListener('input', update);
  folder.addEventListener('input', update);
  update();
  const existing = (id) => config.presets.find((p) => p.id === id);
  const current = brandOf(state.wb);
  const brandBoxes = config.brands.map((b) => h('label', { class: 'fb-check' }, h('input', {
    type: 'checkbox', name: 'fb-preset-brand', value: b.id, checked: b.id === current,
  }), b.label));
  const run = h('button', { type: 'submit', class: 'fb-button fb-primary' }, 'Save preset');
  const submit = async (e) => {
    e.preventDefault();
    message.textContent = '';
    const id = fileName(label.value);
    if (!id) { message.textContent = 'Give the preset a name.'; label.focus(); return; }
    const path = target();
    const same = existing(id);
    // eslint-disable-next-line no-alert
    if (same && !window.confirm(`A preset "${same.label}" already exists. Replace it?`)) return;
    run.disabled = true;
    run.textContent = 'Saving…';
    try {
      // eslint-disable-next-line no-alert
      if (!same && await state.da.exists(path) && !window.confirm(`${path}.json already exists. Overwrite it with this form?`)) return;
      await state.da.putSheet(path, state.wb);
      let settings = {};
      try { settings = await state.da.getSheet(CONFIG_PATH); } catch (err) { if (!/no sheet/i.test(err.message)) throw err; }
      const brands = [...dialog.querySelectorAll('input[name="fb-preset-brand"]:checked')].map((b) => b.value);
      const row = {
        id,
        label: text(label.value),
        description: text(description.value),
        source: path,
        brands,
        order: same?.order,
      };
      const saved = await state.da.putSheet(CONFIG_PATH, upsertPresetRow(settings, row));
      state.config = parseConfig(saved);
      status(`Saved the preset "${text(label.value)}": it is now under "Start from" in New form.`, 'ok');
      close();
    } catch (err) {
      message.textContent = err.message;
    } finally {
      run.disabled = false;
      run.textContent = 'Save preset';
    }
  };
  dialog.append(h(
    'form',
    { onsubmit: submit },
    h('p', { class: 'fb-hint' }, `Saves a copy of this form and lists it in the site settings (${CONFIG_PATH}.json), so authors can start new forms from it.`),
    h('div', { class: 'fb-field' }, h('label', { htmlFor: 'fb-preset-label' }, 'Preset name'), label, file),
    h('div', { class: 'fb-field' }, h('label', { htmlFor: 'fb-preset-desc' }, 'Description (optional)'), description),
    h('div', { class: 'fb-field' }, h('label', { htmlFor: 'fb-preset-folder' }, 'Presets folder'), h('div', { class: 'fb-input-browse' }, folder, folderBrowseButton(folder, update))),
    brandBoxes.length ? h('fieldset', { class: 'fb-field' }, h('legend', {}, 'Offer it for (none ticked = every brand)'), brandBoxes) : null,
    message,
    h('div', { class: 'fb-dialog-actions' }, h('button', { type: 'button', class: 'fb-button', onclick: close }, 'Cancel'), run),
  ));
  document.body.append(dialog);
  dialog.showModal();
  label.focus();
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
        class: 'fb-button fb-primary', href: `${sitePreviewOrigin()}${page}`, target: '_blank', rel: 'noopener',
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
    chainCheck(),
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

/** Chained forms: does the next form's page exist on the preview site, with a form on it? */
function chainCheck() {
  const next = text(state.tree?.forms[0]?.row['Next Form Page']);
  if (!next) return null;
  const line = h('p', { class: 'fb-hint', role: 'status' }, `Continues to ${next}: checking…`);
  const page = normalisePath(next);
  fetch(`${page}.plain.html`, { cache: 'no-store' })
    .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
    .then((html) => {
      line.textContent = /form-container/i.test(html)
        ? `Continues to ${page}: the page has a form. ✓`
        : `Continues to ${page}: that page has no form on it yet.`;
    })
    .catch(() => { line.textContent = `Continues to ${page}: that page isn't on the preview site yet.`; });
  return line;
}

/** "Open a form": the asset-picker-style browser (form-picker.js). */
async function openDialog() {
  const { config } = state;
  const folder = state.path && !state.isNew ? state.path.replace(/\/[^/]*$/, '') || '/' : startFolder(config, brandOf(state.wb));
  const locations = [
    ['Site root', '/'],
    ['Forms folder', config.settings.defaultFolder],
    ...config.brands.filter((b) => b.defaultFolder).map((b) => [`${b.label} forms`, b.defaultFolder]),
    config.settings.presetsFolder ? ['Presets', config.settings.presetsFolder] : null,
  ].filter(Boolean).filter(([, p], i, all) => all.findIndex(([, q]) => q === p) === i);
  const path = await pickForm({
    start: folder,
    list: state.mode === 'da' ? (f) => state.da.list(f) : null,
    read: readSheet,
    recent: readStore(RECENT_KEY, []),
    locations,
    current: state.isNew ? '' : state.path,
  });
  if (!path) return;
  // eslint-disable-next-line no-alert
  if (isDirty() && !window.confirm('Discard your unsaved changes?')) return;
  await load(path);
}

/* ------------------------------------------------------------------------------------ */
/* outline                                                                              */
/* ------------------------------------------------------------------------------------ */

const isWizardRow = (row) => /^wizard$/i.test(text(row?.Display));
/** "Step 2" for a section inside a wizard (closing screens: "Closing screen"). */
function stepLabel(node) {
  const parent = state.tree.nodes.get(keyOf('form-container', node.parentId));
  const isStep = (c) => (c.kind === 'form-container' || c.kind === 'form-include') && c.type !== 'broken';
  if (!parent || !isWizardRow(parent.row) || !isStep(node)) return '';
  if (/^result$/i.test(text(node.row['Step Type']))) return 'Closing screen';
  const steps = parent.children.filter((c) => isStep(c) && !/^result$/i.test(text(c.row['Step Type'])));
  return `Step ${steps.indexOf(node) + 1}`;
}

const typeOf = (node) => {
  if (node.type === 'broken') return 'Problem';
  if (node.type === 'form') return isWizardRow(node.row) ? 'Wizard form' : 'Form';
  if (node.kind === 'form-container') return stepLabel(node) || (isWizardRow(node.row) ? 'Wizard' : 'Section');
  if (node.kind === 'form-include' && stepLabel(node)) return `${stepLabel(node)} (sub-form)`;
  const t = TYPES[node.kind];
  return t.typeLabel ? t.typeLabel(node.row) : t.label;
};
const labelOf = (node) => {
  if (node.type === 'broken') return node.id || '(no ID)';
  const t = TYPES[node.kind];
  return text(node.row[t.labelCol]) || text(node.row[t.nameCol]) || text(node.row['Aria Label'])
    || (node.kind === 'form-include' && text(node.row.Source).replace(/\.json$/i, '').split('/').pop()) || node.id;
};
const parentOf = (node) => state.tree.nodes.get(keyOf('form-container', node.parentId));

function select(key, { scroll = true } = {}) {
  state.selected = key;
  app.querySelectorAll('.fb-node-row[aria-current]').forEach((el) => el.removeAttribute('aria-current'));
  app.querySelectorAll('.fb-node-row').forEach((el) => {
    if (el.dataset.key === key) el.setAttribute('aria-current', 'true');
  });
  renderSettings();
  renderLayoutBar();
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
  const into = state.tree.nodes.get(keyOf('form-container', containerId));
  if (item.needsWizard && !isWizardRow(into?.row)) {
    status('Select a wizard (or a step in it) first: steps go inside a wizard.', 'error');
    return;
  }
  // the row values of each field this entry adds ("Saved as" from the label)
  const prepare = (kind, values) => {
    const v = { ...values };
    const type = TYPES[kind];
    if (type.nameCol) v[type.nameCol] = camelCase(v[type.labelCol]);
    return v;
  };
  const first = prepare(item.kind, {
    ...item.values,
    ...(item.minAge ? { 'Min Age': state.config.settings.dobMinAge || DEFAULT_DOB_MIN_AGE } : {}),
  });
  const more = (item.also || []).map((a) => ({ kind: a.kind, values: prepare(a.kind, a.values) }));
  const layout = item.layout || {};
  const keys = [];
  edit(() => {
    const added = addNode(state.wb, item.kind, containerId, first, {
      afterKey, columns: TYPES[item.kind].columns, layout,
    });
    keys.push(added);
    // a new wizard comes with its first steps
    const wizardId = added.split(':')[1];
    (item.steps || []).forEach((title) => addNode(state.wb, 'form-container', wizardId, {
      Title: title, 'Title Level': 'h3',
    }, { columns: TYPES[item.kind].columns }));
    // more fields of the same entry (e.g. Last name), each right after the previous one
    more.forEach((m) => {
      keys.push(addNode(state.wb, m.kind, containerId, m.values, {
        afterKey: keys[keys.length - 1], columns: TYPES[m.kind].columns, layout,
      }));
    });
    return added;
  });
  // make each new field's "Saved as" unique as well
  keys.forEach((key) => {
    const node = state.tree.nodes.get(key);
    const col = TYPES[node?.kind]?.nameCol;
    if (!col) return;
    const names = new Set([...state.tree.nodes.values()]
      .filter((n) => n !== node && n.row && TYPES[n.kind]?.nameCol)
      .map(dataName));
    let name = node.row[col];
    for (let i = 2; names.has(name); i += 1) name = `${node.row[col]}${i}`;
    node.row[col] = name;
  });
  select(keys[0]);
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
  moveTo(dragKey, targetKey, zone);
}

/** Move an item before / after another one, or into a section (outline and Layout mode). */
function moveTo(key, targetKey, zone) {
  const target = state.tree.nodes.get(targetKey);
  if (!target || !key || key === targetKey || !state.tree.nodes.has(key)) return;
  const ok = edit(() => {
    if (zone === 'into') return moveNode(state.wb, key, target.id, null);
    const parent = parentOf(target);
    if (!parent) return false;
    if (zone === 'before') return moveNode(state.wb, key, parent.id, target.key);
    const sibs = parent.children;
    const next = sibs[sibs.indexOf(target) + 1];
    return moveNode(state.wb, key, parent.id, next && next.key !== key ? next.key : null);
  });
  if (!ok) {
    state.undo.pop();
    status('A section can\'t be moved inside itself.', 'error');
  }
  select(key, { scroll: false });
}

/* ---- Layout mode (the AEM layout grid): width and space before, per device ---- */

function sendLayout() {
  ui.frame.contentWindow?.postMessage({ type: 'fb-layout', on: state.layout, device: state.device }, window.location.origin);
}

/** Change the selected item's layout on the device shown, as one undo step. */
function changeLayout(key, values) {
  const node = state.tree.nodes.get(key);
  if (!node?.orderRow) return;
  edit(() => setLayout(state.wb, node, state.device, values), { settings: true });
  renderLayoutBar();
}

/** The toolbar for the selected item (keyboard and screen reader friendly twin of the handles). */
function renderLayoutBar() {
  const bar = ui?.layoutBar;
  if (!bar) return;
  bar.hidden = !state.layout;
  bar.textContent = '';
  if (!state.layout) return;
  const node = state.tree?.nodes.get(state.selected);
  if (!node || node.type === 'form' || !node.orderRow) {
    bar.append(h('p', { class: 'fb-hint' }, `Layout (${state.device}): select an item in the preview or the outline. Drag it to move it; drag its right edge to resize it and its left edge to leave space before it.`));
    return;
  }
  const l = effectiveLayout(state.wb, node, state.device);
  const end = l.offset + l.width;
  const btn = (label, title, onclick, disabled = false) => h('button', {
    type: 'button', class: 'fb-button fb-layout-btn', title, 'aria-label': title, disabled, onclick,
  }, label);
  bar.append(
    h('span', { class: 'fb-layout-info', 'aria-live': 'polite' }, `${labelOf(node)} · ${state.device}: ${l.width} of ${l.cols} columns, starts at column ${l.offset + 1}${l.own.width ? '' : ' (width as on the smaller screen)'}`),
    btn('↑', 'Move up', () => { edit(() => nudgeNode(state.wb, node.key, -1)); select(node.key, { scroll: false }); }),
    btn('↓', 'Move down', () => { edit(() => nudgeNode(state.wb, node.key, 1)); select(node.key, { scroll: false }); }),
    btn('←', 'Move left (less space before)', () => changeLayout(node.key, { offset: l.offset - 1 }), l.offset === 0),
    btn('→', 'Move right (more space before)', () => changeLayout(node.key, { offset: l.offset + 1, width: Math.min(l.width, l.cols - l.offset - 1) }), end >= l.cols && l.width === 1),
    btn('−', 'Narrower', () => changeLayout(node.key, { width: l.width - 1 }), l.width <= 1),
    btn('+', 'Wider', () => changeLayout(node.key, { width: l.width + 1 }), end >= l.cols),
    btn('Full width', `Full width on ${state.device}`, () => changeLayout(node.key, { offset: '', width: 'full' })),
    btn('Reset', `Use the smaller screen's layout on ${state.device}`, () => changeLayout(node.key, { offset: '', width: '' }), state.device === 'Mobile' && !l.own.width && !l.own.offset),
  );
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
  if (node.kind === 'form-include') flags.push(h('span', { class: 'fb-flag', title: `Sub-form: ${text(node.row?.Source) || 'not chosen yet'}. Edit it in its own sheet.` }, '🔗'));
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
  }, ADD_GROUPS.map((group) => {
    const items = ADD_MENU.filter((item) => (item.group || 'Fields') === group);
    if (!items.length) return null;
    const headingId = nextId('fb-add-group');
    return h(
      'div',
      { class: 'fb-add-group', role: 'group', 'aria-labelledby': headingId },
      h('p', { class: 'fb-add-group-title', id: headingId }, group),
      items.map((item) => h('button', {
        type: 'button',
        role: 'menuitem',
        class: 'fb-add-item',
        onclick: () => { menu.hidden = true; addItem(item); },
      }, item.label)),
    );
  }));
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
    case 'api-picker': {
      // the APIs a button can trigger: the settings sheet's apis tab
      const apis = state.config.apis || [];
      const opts = [['', 'The form\'s own save (Saving settings)'], ...apis.map((a) => [a.id, `${a.label} (${a.method} ${a.endpoint})`]), ['custom', 'Another endpoint…']];
      if (value && !opts.some(([v]) => v === value)) opts.push([value, `${value} (not in the settings sheet)`]);
      const apiHint = apis.length ? null : h('p', { class: 'fb-hint' }, 'Add APIs to the apis tab of the site settings sheet (/configs/form-builder) to pick them here.');
      return h('div', {}, wrap(h('select', {
        id,
        'aria-describedby': described,
        dataset: { col: f.col },
        onchange: (e) => {
          state.typing = false;
          snapshot();
          const pick = e.target.value;
          const api = apis.find((a) => a.id === pick);
          row['Action API'] = pick;
          if (api) Object.assign(row, { 'Action Method': api.method, 'Action Endpoint': api.endpoint, 'Action API Base': api.base });
          if (!pick) Object.assign(row, { 'Action Method': '', 'Action Endpoint': '', 'Action API Base': '' });
          if (pick === 'custom' && !text(row['Action Method'])) row['Action Method'] = 'POST';
          changed({ settings: true });
        },
      }, opts.map(([v, l]) => h('option', { value: v, selected: v === value }, l)))), apiHint);
    }
    case 'list-picker': {
      // the registered option lists: the settings sheet's lists tab
      const lists = state.config.lists || [];
      const opts = [['', 'Pick a list…'], ...lists.map((l) => [l.id, `${l.label} (${l.source}: ${l.url})`])];
      if (value && !opts.some(([v]) => v.toLowerCase() === value.toLowerCase())) opts.push([value, `${value} (not in the lists tab)`]);
      const listHint = lists.length ? null : h('p', { class: 'fb-hint' }, 'Add lists to the lists tab of the site settings sheet (/configs/form-builder) to pick them here.');
      return h('div', {}, wrap(h('select', {
        id,
        'aria-describedby': described,
        dataset: { col: f.col },
        onchange: (e) => commitCell(row, f.col, e.target.value),
      }, opts.map(([v, l]) => h('option', { value: v, selected: v.toLowerCase() === value.toLowerCase() }, l)))), listHint);
    }
    case 'field-picker': {
      // the form's fields (by data name) this button sends
      const chosen = new Set(value.split(/[\s,]+/).filter(Boolean));
      const fields = descendants(formNodeOf(node)).filter((n) => n.type === 'field' && dataName(n));
      const names = [...new Set(fields.map(dataName))];
      const box = h('fieldset', { class: 'fb-field fb-field-picker' }, h('legend', {}, f.label));
      if (!names.length) box.append(h('p', { class: 'fb-hint' }, 'This form has no fields yet.'));
      names.forEach((n) => {
        const field = fields.find((x) => dataName(x) === n);
        box.append(h('label', { class: 'fb-check' }, h('input', {
          type: 'checkbox',
          checked: chosen.has(n),
          onchange: (e) => {
            if (e.target.checked) chosen.add(n); else chosen.delete(n);
            commitCell(row, f.col, names.filter((x) => chosen.has(x)).join(', '));
          },
        }), `${labelOf(field)} `, h('code', {}, n)));
      });
      [...chosen].filter((n) => !names.includes(n)).forEach((n) => box.append(h('p', { class: 'fb-problem fb-problem-warn' }, `"${n}" is not a field in this form.`)));
      return box;
    }
    case 'field-select': {
      // one of the form's fields (by data name), e.g. the email field replies go to
      const fields = descendants(formNodeOf(node))
        .filter((n) => n.type === 'field' && dataName(n) && (!f.kinds || f.kinds.includes(n.kind)));
      const opts = [['', f.none || 'None'], ...[...new Set(fields.map(dataName))]
        .map((n) => [n, `${labelOf(fields.find((x) => dataName(x) === n))} (${n})`])];
      if (value && !opts.some(([v]) => v === value)) opts.push([value, `${value} (not a field in this form)`]);
      return wrap(h('select', {
        id,
        'aria-describedby': described,
        dataset: { col: f.col },
        onchange: (e) => { commitCell(row, f.col, e.target.value); refreshSettings(id); },
      }, opts.map(([v, l]) => h('option', { value: v, selected: v === value }, l))));
    }
    case 'validator': {
      const opts = [['', 'None'], ...state.brand.validators.map((v) => [v, v])];
      if (value && !state.brand.validators.includes(value)) opts.push([value, `${value} (not in this brand)`]);
      if (!state.brand.id && !value) return null; // no brand, no brand checks
      return wrap(h('select', {
        id,
        'aria-describedby': described,
        dataset: { col: f.col },
        onchange: (e) => { commitCell(row, f.col, e.target.value); refreshSettings(id); },
      }, opts.map(([v, l]) => h('option', { value: v, selected: v === value }, l))));
    }
    case 'include-source': {
      const input = h('input', {
        type: 'text', id, value, placeholder: f.placeholder, 'aria-describedby': described, oninput: onText,
      });
      const pick = h('button', {
        type: 'button',
        class: 'fb-button',
        disabled: state.mode !== 'da',
        title: state.mode === 'da' ? 'Browse the site\'s forms' : 'Browsing works when the builder is opened from Document Authoring',
        onclick: async () => {
          const start = text(value) ? normalisePath(value).replace(/\/[^/]*$/, '') || '/' : startFolder(state.config, brandOf(state.wb));
          const picked = await pickForms({
            start, list: (folder) => state.da.list(folder), exclude: [state.path], title: 'Choose the sub-form',
          });
          if (picked?.[0]) { commitCell(row, f.col, `${picked[0]}.json`); refreshSettings(id); }
        },
      }, 'Browse…');
      return wrap(h('div', { class: 'fb-input-browse' }, input, pick));
    }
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
    if (f.type === 'boolean') return { field: f.name, op: '=', value: 'true' };
    if (f.type === 'number' && f.group === 'visitor') return { field: f.name, op: '>=', value: String(Math.max(0, f.min ?? 0)) };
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
    }, [['form', 'This form'], ['visitor', 'Visitor']].map(([group, label]) => {
      const list = fields.filter((f) => f.group === group);
      return list.length ? h('optgroup', { label }, list.map((f) => h('option', { value: f.name, selected: f.name === clause.field && !clause.other }, f.label))) : null;
    }));
    if (clause.field && !field) {
      fieldSel.append(h('option', { value: clause.field, selected: true }, `${clause.field} (${isVisitorName(clause.field) ? 'not a visitor value' : 'not a field in this form'})`));
    }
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
        else if (NUMBER_OPS.includes(clause.op) && !/^-?\d/.test(clause.value)) clause.value = '0';
        else if (!clause.value) clause.value = field?.options?.[0]?.value || '';
        apply();
        box.querySelector(`[data-focus="${focusKey('op')}"]`)?.focus();
      },
    }, ops.map(([v, l]) => h('option', { value: v, selected: v === current }, l)));

    let valueEl = null;
    const numeric = field?.type === 'number' && (NUMBER_OPS.includes(clause.op) || field.group === 'visitor');
    if (clause.value || !current.endsWith(' ')) {
      if (numeric) {
        valueEl = h('input', {
          type: 'number',
          value: clause.value,
          min: field.min,
          max: field.max,
          'aria-label': `Condition ${i + 1}: number`,
          dataset: { focus: focusKey('value') },
          oninput: (e) => {
            clause.value = e.target.value.trim();
            apply({ typing: true, redraw: false });
          },
        });
      } else if (field?.options?.length) {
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
      box.append(ta, h('p', { class: 'fb-hint' }, 'One per line: field = value, field != value (nothing after = / != means empty / not empty), field >= 18, visitor.isMember, not …'));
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

  const offsets = BREAKPOINTS.map(({ key, offset }) => {
    const id = nextId('fb-o');
    const value = text(node.orderRow[offset]);
    const opts = [['', 'None (starts at column 1)'], ...Array.from({ length: cols[key] - 1 }, (_, i) => [String(i + 1), `${i + 1} ${i ? 'columns' : 'column'} (starts at column ${i + 2})`])];
    return h(
      'div',
      { class: 'fb-field fb-field-width' },
      h('label', { htmlFor: id }, `${key}: space before`),
      h('select', {
        id,
        onchange: (e) => { edit(() => setLayout(state.wb, node, key, { offset: e.target.value === '' ? '' : Number(e.target.value) }), { settings: true }); },
      }, opts.map(([v, l]) => h('option', { value: v, selected: v === value }, l))),
    );
  });
  return [...BREAKPOINTS.map(({ key, span }) => {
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
  }), ...offsets, h('p', { class: 'fb-hint' }, 'Tip: switch on Layout above the preview to drag and resize items right in the form.')];
}

/** Which visitor.* values a form's rules read (and that they are never sent). */
function visitorSummary(form) {
  const labels = new Map(visitorFields().map((f) => [f.name, f.label]));
  const names = [...new Set([form, ...descendants(form)].filter((n) => n.row)
    .flatMap((n) => visitorNamesIn(parseRule(n.row))))];
  if (!names.length) return h('p', { class: 'fb-hint' }, 'None. Use the Visitor group in "Show when" to show parts of the form only to some visitors.');
  return [
    h('ul', { class: 'fb-visitor-list' }, names.map((n) => h('li', {}, h('code', {}, n), ` ${labels.get(n) || '(unknown)'}`))),
    h('p', { class: 'fb-hint' }, 'Visitor values only decide what is shown. They are never saved or sent. Try them with "Preview as".'),
  ];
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
  const includeActions = node.kind === 'form-include' && text(row.Source) ? [
    h('button', {
      type: 'button',
      class: 'fb-button',
      onclick: () => {
        // eslint-disable-next-line no-alert
        if (isDirty() && !window.confirm('Discard your unsaved changes and open the sub-form?')) return;
        load(normalisePath(row.Source));
      },
    }, 'Open this sub-form'),
    h('button', {
      type: 'button',
      class: 'fb-button',
      title: 'Replace it with an editable copy of the sub-form (later changes to the sub-form no longer show here)',
      onclick: async () => {
        // eslint-disable-next-line no-alert
        if (!window.confirm(`Copy the content of ${text(row.Source)} into this form? Later changes to the sub-form will no longer show here.`)) return;
        let sub;
        try { sub = await readSheet(normalisePath(row.Source)); } catch (e) { status(e.message, 'error'); return; }
        const ok = edit(() => inlineInclude(state.wb, node.orderRow, row, sub), { settings: true });
        if (ok) { select(keyOf('form-container', node.id)); status('Detached: the sub-form\'s content is now part of this form.', 'ok'); } else status('Nothing to copy from that sub-form.', 'error');
      },
    }, 'Detach'),
  ] : [];
  const actions = node.type === 'form' ? [] : [
    ...includeActions,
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
    const info = { parent: parentOf(node)?.row };
    const fields = g.fields.filter((f) => !f.when || f.when(row, info))
      .map((f) => control(row, f, node))
      .filter(Boolean);
    if (!fields.length) return;
    ui.settings.append(group(g.title, [g.hint ? h('p', { class: 'fb-hint' }, g.hint) : null, fields], g.open !== false));
    if (i === 0 && node.orderRow !== undefined && node.type !== 'form') ui.settings.append(group('Width', widthGroup(node)));
  });
  if (node.type === 'form') ui.settings.append(group('Visitor data used by this form', visitorSummary(node), false));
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
  sendContentSite(); // the site first, so the form and its personas come from the chosen site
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
    ui.sentSite = undefined; // a (re)loaded preview knows no site yet
    sendContentSite();
    sendShowHidden();
    sendPersona();
    sendRender();
  }
  if (msg.type === 'fb-select' && state.tree?.nodes.has(msg.key)) {
    select(msg.key, { scroll: false });
    app.querySelector('.fb-node-row[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }
  if (msg.type === 'fb-error') status(`Preview error: ${msg.message}`, 'error');
  if (msg.type === 'fb-rendered') sendLayout();
  if (msg.type === 'fb-layout-set' && state.tree?.nodes.has(msg.key)) {
    const values = {};
    if (Number.isInteger(msg.width)) values.width = msg.width;
    if (Number.isInteger(msg.offset)) values.offset = msg.offset;
    state.selected = msg.key;
    changeLayout(msg.key, values);
    select(msg.key, { scroll: false });
  }
  if (msg.type === 'fb-layout-move' && ['before', 'after', 'into'].includes(msg.zone)) {
    moveTo(msg.key, msg.target, msg.zone);
    renderLayoutBar();
  }
  if (msg.type === 'fb-steps') renderSteps(msg.wizards);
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
  // the persona list comes from the chosen site (so: once the site is known), on its own:
  // nothing else (the settings sheet, the form) can hold it up
  loadPersonas().then((personas) => {
    state.personas = personas;
    fillPersonas();
  });
  state.config = await loadConfig(readSheet);
  renderToolbar();
  if (state.config.warnings.length) {
    showBanner(`Site settings (${CONFIG_PATH}.json): ${state.config.warnings.join(' ')}`, [], 'warn');
  }
  const params = new URLSearchParams(window.location.search);
  if (params.has('new')) { newFormDialog(); return; }
  if (params.get('form') && params.get('page')) setPageFor(normalisePath(params.get('form')), normalisePath(params.get('page')));
  const start = params.get('form') || readStore(RECENT_KEY, [])[0];
  if (!start || !(await load(start))) openDialog();
}());
