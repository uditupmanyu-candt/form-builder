/*
 * form-container — assembles a form from a Document Authoring workbook, the way the AEM
 * "Core Form Container" assembles its child components. No code change is needed for a new
 * form: author a new workbook.
 *
 * Block content: row 1 = link to the workbook (e.g. /forms/account-settings-v2.json);
 * optional row 2 = the ID of one top-level container to render (default: all of them).
 *
 * Workbook tabs
 *   form-container  one row per form (top level, no Parent) or section (Parent = another ID):
 *     ID, Parent, Title, Title Level (h2 | h3 | h4), Description, Conditions, Logical Operator
 *     Properties ......... Get data from (api | none), Populate HTTP method (GET | POST),
 *                          Data Pre-population Endpoint, Submit HTTP method (POST | PUT | PATCH),
 *                          Data Submission Endpoint
 *     Also send to ....... Email To, Email Subject, Email Reply-To Field, Email Copy To Field,
 *                          Attach PDF, Sheet, Webhook, Submit Service (the submit service:
 *                          submit-service.js and services/submit-service)
 *     Post Submission .... Redirect URL, Refresh Page After Submit, Clear Form After Submit
 *     Submission Payload . Post Body Map, Submit Data Path, Submit Data Name,
 *                          Additional Payload Mapping, Init Array Elements, Submit Pristine Form
 *     Error Messages ..... Error Map, Default Error Message
 *     Advanced ........... Prepopulated Map, API Base, Auth Token Key, Sign-in Message,
 *                          Sign-in URL, Preview Data (sample data while signed out)
 *     Accessibility ...... Aria Label
 *     (sections inherit API Base / Auth Token Key / Sign-in / Preview Data from their parent)
 *   form-text, form-dropdown, form-options, form-date, form-button
 *                   one row per component, columns as in components/<tab>.js
 *   order           Container, Component (form text | form dropdown | form options | form date
 *                   | form button | form container), ID, Desktop Cols, Tablet Cols, Mobile Cols
 *                   (1-12). Rows are placed in this order; a section not listed is appended to
 *                   its parent.
 *
 * Sample API: an `API Base` that is a path on this site (e.g. /udit/drafts/udit/sample-api) is a
 * replica of the API made of sheets, one per endpoint (sample-api.js): loads, options and saves
 * work for the test persona previewed, and nothing is sent anywhere.
 *
 * Pop-up: `Open As` = popup on the form row shows it in a pop-up (popup.js), opened by a button,
 * a `#<Popup Link>` link, or on load. Blank = in the page, as before.
 *
 * Sub-forms: an `order` row with Component = form include places another form (or one of its
 * sections) here — see include.js. They are expanded before anything else.
 *
 * Chained forms: `Next Form Page` + `Carry Answers` (all, or data names) on form A; form B
 * reads them with `Get data from` = previous. Session only, read once (see CARRY_KEY).
 *
 * Saving: `Send back` on the form row picks what is sent —
 *   (blank) / everything loaded .. the whole data object loaded for the form (prefill response,
 *                                  remapped by Prepopulated Map) with the edited values merged in
 *                                  (the source's behaviour; what existing forms rely on)
 *   form fields ................... only this form's own fields (the default for new forms)
 *   changed fields ................ only the fields the visitor changed
 *
 * Visitor data (scripts/visitor/visitor.js): rules can read `visitor.*` (visitor.isMember,
 * visitor.age >= 18 …). Loaded only when a rule uses it (and on preview hosts, for personas).
 * Visitor values are NEVER sent: not as a field, not through any payload setting.
 * `When hidden for visitor` = `leave out` on a section or field: when its rule reads visitor
 * values only, it is worked out once and a false result leaves it (and everything inside) out
 * of the page entirely — not drawn, not prefilled, not checked, not sent. Rules that also read
 * answers fall back to hide / show.
 * Test personas (preview hosts only): no API is called and nothing is sent; a badge says so.
 */
import {
  conditionNames, fetchJson, getPath, isEmptyValue, isTrue, lines, makeCondition, parseArrowMap,
  parseEqualsMap, resolveSource, richText, setPath, sheetRows, syncAria, text,
} from './form-utils.js';
import { getToken, markSignedOut } from '../../scripts/visitor/auth.js';
import { loadCSS } from '../../scripts/aem.js';
import {
  brandAssets, loadOrgBrands, mergeHooks, resolveBrand,
} from './brands/brands.js';
import { isSampleApi, sampleGet, sampleSave } from './sample-api.js';
import { msg } from './messages.js';
import { loadSiteConfig, siteLists, siteSettings } from './site-config.js';
import { fetchSheetAll } from './options.js';
import { attachBrandCheck } from './validators.js';
import { buildRequest, describeFiles, requestSettings } from './submit.js';
import { PROVIDERS, captchaOf, mountCaptcha } from './captcha.js';
import {
  SERVICE_MAX_BYTES, fileBytes, formPathOf, serviceFor, serviceOutcome, serviceRequest,
} from './submit-service.js';

const COMPONENTS = ['form-text', 'form-dropdown', 'form-options', 'form-date', 'form-lookup',
  'form-consent', 'form-file', 'form-hidden', 'form-button'];
const RULE_TABS = ['form-container', ...COMPONENTS];
const VISITOR = 'visitor.';
const isVisitorName = (name) => text(name).startsWith(VISITOR);
// a payload setting that reads or writes a visitor value (never sent: see "Visitor data" above)
const mentionsVisitor = (value) => /(^|[\s=:,>-])visitor\./.test(String(value ?? ''));
const LEAVE_OUT = /^leave[\s-]*out$/i;
// preview hosts, and the Form Builder's preview wherever it runs (a test persona may be active)
const previewHost = () => {
  const { hostname, pathname } = window.location;
  return hostname === 'localhost' || hostname.endsWith('.aem.page')
    || pathname.startsWith('/tools/form-builder');
};

/**
 * The form's brand and theme (the `Brand` / `Theme` cells of its first form row): the brand's
 * and the theme's CSS and optional hooks, as the org sheet defines them (brands/brands.js).
 * No brand, or one the org doesn't have = the org's default brand.
 */
async function loadBrand(workbook) {
  const rows = sheetRows(workbook, 'form-container').filter((r) => text(r.ID));
  const ids = new Set(rows.map((r) => text(r.ID)));
  const first = rows.find((r) => !text(r.Parent) || !ids.has(text(r.Parent)));
  const org = await loadOrgBrands();
  const {
    brand, theme, asked, unknown,
  } = resolveBrand(org, first?.Brand, first?.Theme);
  // eslint-disable-next-line no-console
  if (unknown) console.warn(`form-container: no brand "${asked}" in the org sheet, using "${brand}"`);
  const def = org.brands.get(brand);
  if (!def) return { id: '', theme: '', hooks: {} };
  const files = brandAssets(def, theme);
  const [mods] = await Promise.all([
    Promise.all(files.js.map((src) => import(src).then((m) => m.default || {}).catch(() => ({})))),
    Promise.all(files.css.map((href) => loadCSS(href).catch(() => {}))),
  ]);
  return { id: brand, theme: files.theme, hooks: mergeHooks(mods) };
}

/** Run a brand hook; a hook that throws is logged and skipped, never breaks the form. */
function callHook(brand, name, ...args) {
  const fn = brand.hooks?.[name];
  if (typeof fn !== 'function') return undefined;
  try {
    return fn(...args);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.warn(`form-container brand "${brand.id}": ${name} failed`, e);
    return undefined;
  }
}

/*
 * Chained forms: form A (`Next Form Page`, `Carry Answers`) hands answers to form B
 * (`Get data from` = previous) through the browser session ONLY — never the URL, never visitor
 * values. Read once, then cleared; older than 30 minutes = ignored.
 */
const CARRY_KEY = 'fc-carry';
const CARRY_MAX_AGE = 30 * 60 * 1000;

function writeCarry(from, values) {
  try {
    sessionStorage.setItem(CARRY_KEY, JSON.stringify({ from, at: Date.now(), values }));
  } catch { /* storage blocked: form B simply starts empty */ }
}

function takeCarry() {
  try {
    const entry = JSON.parse(sessionStorage.getItem(CARRY_KEY) || 'null');
    sessionStorage.removeItem(CARRY_KEY);
    if (!entry || Date.now() - entry.at > CARRY_MAX_AGE) return {};
    return entry.values || {};
  } catch {
    return {};
  }
}

/**
 * Sample data (`Preview Data`): a sheet of key / value rows, or a JSON object shaped like the
 * API's own response (a saved sample of it). Visitor values never come from it.
 */
// a sample users sheet's columns that describe the visitor (visitor.*), not their data
const USER_COLUMNS = ['id', 'label', 'signed in', 'membership', 'package', 'safe play', 'age',
  'school partner', 'show'];

function applySample(data, sample, persona = '') {
  const rows = sheetRows(sample, 'data');
  // a sample users sheet (one row per kind of visitor): the row of the visitor previewed as
  if (rows.length && 'ID' in rows[0] && !('key' in rows[0])) {
    const row = rows.find((r) => text(r.ID).toLowerCase() === (persona || 'signed-out'));
    Object.entries(row || {}).forEach(([col, value]) => {
      const name = col.trim();
      if (USER_COLUMNS.includes(name.toLowerCase()) || isVisitorName(name) || text(value) === '') return;
      setPath(data, name === 'Coach Type' ? 'coachType' : name, value);
    });
    return;
  }
  const keyed = rows.filter((r) => text(r.key));
  if (keyed.length) {
    keyed.forEach((r) => { if (!isVisitorName(r.key)) setPath(data, text(r.key), r.value); });
  } else if (sample && typeof sample === 'object' && !Array.isArray(sample)) {
    Object.entries(sample).forEach(([k, v]) => {
      if (!k.startsWith(':') && k !== 'visitor') data[k] = JSON.parse(JSON.stringify(v));
    });
  }
}

/** fetch → { status, json } (json null when the body isn't JSON); network errors → status 0. */
async function request(url, init) {
  try {
    const resp = await fetch(url, init);
    if (resp.status === 401) markSignedOut();
    const json = await resp.json().catch(() => null);
    return { status: resp.status, ok: resp.ok, json };
  } catch {
    return { status: 0, ok: false, json: null };
  }
}
const kindOf = (value) => text(value).replace(/[\s_]+/g, '-').toLowerCase();
const isFile = (v) => typeof File !== 'undefined' && v instanceof File;
/** A copy of answers / loaded data, like a JSON round trip, except that a File stays itself. */
const clone = (obj) => {
  const copy = (v) => {
    if (Array.isArray(v)) return v.map((x) => (x === undefined ? null : copy(x)));
    if (v && typeof v === 'object' && !isFile(v)) {
      return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined)
        .map(([k, x]) => [k, copy(x)]));
    }
    return v;
  };
  return copy(obj ?? {});
};

/**
 * Where an item sits on its container's grid, per breakpoint (the AEM layout grid):
 *   <Breakpoint> Cols    width: 1-12, or `full` / empty (the whole row)
 *   <Breakpoint> Offset  empty columns before it (0-11, optional): it starts at column offset + 1
 * A blank width uses the next smaller breakpoint's (Desktop ← Tablet ← Mobile); a blank offset is
 * none (space before only where it is set). Both are clamped to the grid, so an item never
 * reaches past its container.
 * @param {object} cols grid columns per breakpoint ({ m, t, d })
 */
const LAYOUT = [['m', 'Mobile'], ['t', 'Tablet'], ['d', 'Desktop']];
function setSpan(el, row, cols = { m: 12, t: 12, d: 12 }) {
  let width = 'full';
  LAYOUT.forEach(([bp, name]) => {
    const w = text(row?.[`${name} Cols`]).toLowerCase();
    if (w === 'full') width = 'full';
    else if (Number.parseInt(w, 10) >= 1) width = Number.parseInt(w, 10);
    const offset = Math.max(0, Number.parseInt(text(row?.[`${name} Offset`]), 10) || 0);
    const n = cols[bp] || 12;
    const start = Math.min(offset, n - 1);
    let value;
    if (width === 'full') value = start ? `${start + 1} / -1` : '1 / -1';
    else {
      const w2 = Math.max(1, Math.min(width, n - start));
      value = start ? `${start + 1} / span ${w2}` : `span ${w2}`;
    }
    el.style.setProperty(`--fc-span-${bp}`, value);
  });
}

function sectionEl(container) {
  const { row } = container;
  const el = document.createElement(container.parent ? 'section' : 'div');
  el.className = container.parent ? 'fc-item fc-section' : 'fc-form-body';
  el.dataset.container = container.id;
  if (text(row['Step Type'])) el.dataset.stepType = text(row['Step Type']).toLowerCase();
  if (text(row.Title)) {
    const level = /^h[2-6]$/i.test(text(row['Title Level'])) ? text(row['Title Level']).toLowerCase() : 'h2';
    const h = document.createElement(level);
    h.className = 'fc-title';
    h.textContent = text(row.Title);
    el.append(h);
  }
  if (text(row.Description)) {
    const d = document.createElement('div');
    d.className = 'fc-section-description';
    d.append(richText(row.Description));
    el.append(d);
  }
  const grid = document.createElement('div');
  grid.className = 'fc-grid';
  el.append(grid);
  container.el = el;
  container.grid = grid;
  return el;
}

export default async function decorate(block) {
  const rows = [...block.children];
  const link = block.querySelector('a[href]');
  const only = text(rows[1]?.textContent);
  const source = link ? new URL(link.getAttribute('href'), window.location.href).href : '';
  block.textContent = '';
  if (!source) return;
  // the site's messages and settings (default-country …) load alongside the form's sheet
  const [loaded] = await Promise.all([fetchJson(source), loadSiteConfig()]);
  let workbook = loaded;
  if (!workbook) return;

  /* ---- sub-forms (form include): put their content in place first ---- */
  if (sheetRows(workbook, 'order').some((o) => /^form[\s_-]*include$/i.test(text(o.Component)))) {
    const { expandIncludes } = await import('./include.js');
    workbook = await expandIncludes(workbook, {
      source,
      // relative to the form's sheet (the builder preview passes a blob: URL: use the page)
      load: (path) => fetchJson(new URL(path, source.startsWith('blob:') ? window.location.href : source).href),
      // eslint-disable-next-line no-console
      warn: (message) => console.warn(`form-container: ${message}`),
    });
  }

  /* ---- brand (look + optional hooks) ---- */
  const brand = await loadBrand(workbook);
  if (brand.id) block.classList.add(`fc-brand-${brand.id}`);
  if (brand.theme) block.classList.add(`fc-theme-${brand.theme}`);

  /* ---- visitor (only when a rule reads it, or a persona may be active) ---- */
  const usesVisitor = RULE_TABS.some((t) => sheetRows(workbook, t)
    .some((r) => conditionNames(r.Conditions).some(isVisitorName)));
  let visitor = null;
  let persona = null;
  if (usesVisitor || previewHost()) {
    const { getVisitor, visitorSource } = await import('../../scripts/visitor/visitor.js');
    const provider = typeof brand.hooks.visitorFromProfile === 'function'
      ? (profile) => brand.hooks.visitorFromProfile(profile) : undefined;
    visitor = await getVisitor({ provider });
    persona = (await visitorSource()).persona;
  }
  const hookCtx = Object.freeze({
    brand: brand.id, theme: brand.theme, visitor, persona: !!persona,
  });
  const visitorValue = (name) => visitor?.[name.slice(VISITOR.length)];
  const visitorOnly = (row) => {
    const names = conditionNames(row.Conditions);
    return names.length > 0 && names.every(isVisitorName);
  };
  /** `leave out` + a visitor-only rule that is false for this visitor → not on the page at all. */
  const leftOut = (row) => LEAVE_OUT.test(text(row['When hidden for visitor'])) && visitorOnly(row)
    && !makeCondition(row.Conditions, row['Logical Operator'])(visitorValue);

  /* ---- containers ---- */
  const containerRows = sheetRows(workbook, 'form-container').filter((row) => text(row.ID));
  const removed = new Set(containerRows.filter(leftOut).map((row) => text(row.ID)));
  for (let grew = true; grew;) { // everything inside a left-out section goes too
    grew = false;
    containerRows.forEach((row) => {
      if (!removed.has(text(row.ID)) && removed.has(text(row.Parent))) {
        removed.add(text(row.ID));
        grew = true;
      }
    });
  }
  const containers = new Map();
  containerRows.filter((row) => !removed.has(text(row.ID))).forEach((row) => {
    const id = text(row.ID);
    containers.set(id, {
      id, row, parent: text(row.Parent), children: [], placed: false, components: [],
    });
  });
  containers.forEach((c) => containers.get(c.parent)?.children.push(c));
  const topOf = (c) => {
    let node = c;
    while (node.parent && containers.has(node.parent)) node = containers.get(node.parent);
    return node;
  };
  const inherited = (c, key) => {
    let node = c;
    while (node) {
      if (text(node.row[key])) return text(node.row[key]);
      node = containers.get(node.parent);
    }
    return '';
  };
  /** Grid columns of a container per breakpoint (inherited from its parent, default 12). */
  const gridOf = (c) => Object.fromEntries([['m', 'Mobile'], ['t', 'Tablet'], ['d', 'Desktop']]
    .map(([bp, name]) => {
      const n = Number.parseInt(inherited(c, `${name} Grid Columns`), 10);
      return [bp, n >= 1 && n <= 12 ? n : 12];
    }));
  containers.forEach((c) => {
    sectionEl(c);
    // AEM grid size per breakpoint (Grid Columns), inherited from the parent when blank
    [['Mobile Grid Columns', '--fc-grid-m'], ['Tablet Grid Columns', '--fc-grid-t'], ['Desktop Grid Columns', '--fc-grid-d']]
      .forEach(([key, prop]) => {
        const n = Number.parseInt(inherited(c, key), 10);
        if (n >= 1 && n <= 12) c.grid.style.setProperty(prop, n);
      });
  });

  /* ---- components, in order-tab sequence ---- */
  const tabs = Object.fromEntries(COMPONENTS.map((k) => [k, sheetRows(workbook, k)]));
  // one token source (scripts/visitor/auth.js); a form's own Auth Token Key wins; none for personas
  const authToken = (c) => (persona ? '' : getToken({ key: inherited(c, 'Auth Token Key') }));
  // the sample API (sheets standing in for the real API, see sample-api.js): who is asking
  const sampleUser = persona?.name || '';
  // the form's current answers, for option lists that read them (set per form below)
  const answersOf = new Map();
  /**
   * Option lists (options.js): a sheet is read in full and filtered here; an API gets the params
   * as a query (GET) or a JSON body (POST), with the sign-in; the sample API answers from its
   * sheets (filtered here); an https:// address (a registered list) is called without sign-in.
   */
  const optionsRequest = (c) => async ({
    kind, url, method, params,
  }) => {
    if (kind === 'sheet') return { json: await fetchSheetAll(url, fetchJson), filter: true };
    const base = inherited(c, 'API Base');
    const absolute = /^https:\/\//i.test(url);
    if (!absolute && isSampleApi(base)) {
      const r = await sampleGet(base, url, sampleUser, (u) => fetchSheetAll(u, fetchJson));
      return { json: r.ok ? r.json : null, filter: true };
    }
    const target = absolute ? url : `${base}${url}`;
    const token = absolute ? '' : authToken(c);
    const headers = token ? { Authorization: `Bearer ${token}` } : {};
    let r;
    if (method === 'POST') {
      const body = {};
      params.forEach(([k, v]) => setPath(body, k, v));
      r = await request(target, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } else {
      const query = new URLSearchParams(params).toString();
      const sep = target.includes('?') ? '&' : '?';
      r = await request(query ? `${target}${sep}${query}` : target, token ? { headers } : undefined);
    }
    return { json: r.ok ? r.json : null, filter: false };
  };
  const ctxFor = (c) => ({
    request: optionsRequest(c),
    lists: siteLists(),
    values: () => answersOf.get(topOf(c))?.() || {},
  });

  const orderRows = sheetRows(workbook, 'order');
  const built = await Promise.all(orderRows.map(async (row) => {
    const kind = kindOf(row.Component);
    const container = containers.get(text(row.Container));
    if (!container) return null;
    if (kind === 'form-container') {
      const section = containers.get(text(row.ID));
      return section ? { row, container, section } : null;
    }
    if (!COMPONENTS.includes(kind)) return null;
    const def = tabs[kind].find((r) => text(r.ID) === text(row.ID));
    if (!def || leftOut(def)) return null;
    const { default: create } = await import(`./components/${kind}.js`);
    const component = await create(def, ctxFor(container));
    // a brand check named in the `Validator` cell runs after the field's own checks
    const check = brand.hooks.validators?.[text(def.Validator)];
    // (it may be asynchronous, and reads the form's current answers: validators.js)
    if (typeof check === 'function' && typeof component.message === 'function') {
      attachBrandCheck(component, check, {
        context: () => Object.freeze({
          ...hookCtx, field: component.name, values: answersOf.get(topOf(container))?.() || {},
        }),
        // eslint-disable-next-line no-console
        warn: (e) => console.warn(`form-container brand "${brand.id}": validator ${text(def.Validator)} failed`, e),
      });
    }
    return { row, container, component };
  }));
  built.filter(Boolean).forEach(({
    row, container, section, component,
  }) => {
    // which order-tab row placed it (the Form Builder preview matches items by this, not position)
    (section || component).el.dataset.fcItem = `${kindOf(row.Component)}:${text(row.ID)}`;
    if (section) {
      setSpan(section.el, row, gridOf(container));
      container.grid.append(section.el);
      section.placed = true;
    } else {
      setSpan(component.el, row, gridOf(container));
      container.grid.append(component.el);
      topOf(container).components.push(component);
      component.section = container;
    }
  });
  containers.forEach((c) => {
    if (c.parent && !c.placed && containers.has(c.parent)) {
      setSpan(c.el, null);
      containers.get(c.parent).grid.append(c.el);
    }
  });

  /* ---- one <form> per top-level container ---- */
  const tops = [...containers.values()].filter((c) => !c.parent || !containers.has(c.parent))
    .filter((c) => !only || c.id === only);
  const notice = document.createElement('div');
  notice.className = 'fc-notice';
  notice.hidden = true;
  block.append(notice);

  await Promise.all(tops.map(async (top) => {
    const { row } = top;
    const form = document.createElement('form');
    form.className = 'fc-form';
    form.noValidate = false;
    if (text(row['Aria Label'])) form.setAttribute('aria-label', text(row['Aria Label']));
    form.append(top.el);
    block.append(form);

    // a list waiting for the field it depends on has no controls yet, but is a field
    const components = top.components.filter((c) => c.controls.length || c.reloadOptions);
    const buttons = top.components.filter((c) => c.kind === 'form-button');
    const byControl = new WeakMap();
    components.forEach((c) => c.controls.forEach((ctrl) => byControl.set(ctrl, c)));

    /* who may send it: Requires Sign-in (blank = yes, as before); false = anyone */
    const requiresSignIn = !/^(false|no|0|off)$/i.test(text(row['Requires Sign-in']));
    const signedOutNotice = () => {
      if (requiresSignIn) notice.dataset.mode = notice.dataset.mode || 'signed-out';
    };
    // the sample API keeps a signed-out visitor's save of a public form as "anonymous"
    const saveAs = () => (!requiresSignIn && (!sampleUser || sampleUser === 'signed-out') ? 'anonymous' : sampleUser);

    /* prefill */
    const token = authToken(top);
    let data = {};
    let signedIn = false;
    const endpoint = text(row['Data Pre-population Endpoint']);
    const withoutVisitor = (entries) => entries.filter(({ key, value }) => !isVisitorName(key)
      && !mentionsVisitor(value));
    if (/^previous$/i.test(text(row['Get data from']))) {
      // the answers form A carried over (session only, read once; no API involved)
      Object.entries(takeCarry()).forEach(([name, value]) => {
        if (!isVisitorName(name)) setPath(data, name, value);
      });
      signedIn = persona ? !!visitor?.signedIn : !!token;
    } else if (/^api$/i.test(text(row['Get data from'])) && endpoint && isSampleApi(inherited(top, 'API Base'))) {
      // the sample API: the previewed user's row of the endpoint's sheet (signed out = 401)
      const r = await sampleGet(inherited(top, 'API Base'), endpoint, sampleUser, fetchJson);
      if (r.status === 401) signedOutNotice();
      else {
        signedIn = true;
        data = (r.ok && r.json) || {};
      }
    } else if (persona) {
      // a test persona: no API is called, the sample data (if any) stands in for the prefill
      signedIn = !!visitor?.signedIn;
      if (inherited(top, 'Preview Data')) {
        const sample = await fetchJson(inherited(top, 'Preview Data'));
        applySample(data, sample, persona.name);
      }
    } else if (/^api$/i.test(text(row['Get data from'])) && endpoint && token) {
      signedIn = true;
      const method = text(row['Populate HTTP method']).toUpperCase() || 'GET';
      const body = {};
      withoutVisitor(parseEqualsMap(row['Post Body Map'])).forEach(({ key, value }) => setPath(body, key, resolveSource(value, {})));
      const r = await request(`${inherited(top, 'API Base')}${endpoint}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
        ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
      });
      if (r.status === 401) { // the sign-in expired: signed out, not a blank form
        signedIn = false;
        signedOutNotice();
      } else data = (r.ok && r.json) || {};
    } else if (token) {
      signedIn = true;
    } else if (inherited(top, 'Preview Data')) {
      const sample = await fetchJson(inherited(top, 'Preview Data'));
      applySample(data, sample);
      notice.dataset.mode = 'preview';
    } else {
      signedOutNotice();
    }
    const remap = parseArrowMap(row['Prepopulated Map']);
    if (remap.length) {
      const mapped = {};
      remap.forEach(({ from, to }) => setPath(mapped, to, getPath(data, from)));
      data = mapped;
    }
    text(row['Init Array Elements']).split(',').map((s) => s.trim()).filter(Boolean)
      .forEach((path) => { if (getPath(data, path) == null) setPath(data, path, {}); });

    components.forEach((c) => {
      if (!c.name || isVisitorName(c.name)) return;
      const value = getPath(data, c.name);
      c.setValue(value, { fromApi: true });
      if (c.lockIfFilled && !isEmptyValue(value)) {
        c.setReadonly(true);
        c.el.classList.add('is-locked');
        c.el.querySelector('.fc-label')?.setAttribute('data-locked', ` ${msg('locked')}`);
      }
    });

    /* cascading option lists: lists whose request reads other answers (Request Params
       `store:field`) load now, parents first, with the pre-filled answers; then again when a
       field they read changes. A choice that is no longer offered is cleared. */
    const answers = () => {
      const out = clone(data);
      components.forEach((c) => {
        if (c.name && !isVisitorName(c.name) && !c.el.hidden) setPath(out, c.name, c.getValue());
      });
      return out;
    };
    answersOf.set(top, answers);
    // a lookup's Fill Map: picking a result fills other fields (rules see it as an edit)
    components.filter((c) => 'fillField' in c).forEach((c) => {
      c.fillField = (name, value) => {
        const target = components.find((x) => x !== c && x.name === name);
        if (!target || target.readonly) return;
        target.setValue(value ?? null);
        target.controls[0]?.dispatchEvent(new Event('change', { bubbles: true }));
      };
    });
    const listsReading = (name) => components
      .filter((c) => c.reloadOptions && c.dependsOn?.includes(name));
    const register = (c) => c.controls.forEach((ctrl) => byControl.set(ctrl, c));
    const reloadList = async (c) => {
      await c.reloadOptions(answers());
      register(c);
      if (c.readonly) c.setReadonly(true);
    };
    /** Reload the lists that read `name`, then the lists reading those (once each). */
    const cascade = async (name, seen = new Set()) => {
      await Promise.all(listsReading(name).filter((c) => !seen.has(c)).map(async (c) => {
        seen.add(c);
        const before = JSON.stringify(c.getValue() ?? null);
        await reloadList(c);
        c.validate();
        if (JSON.stringify(c.getValue() ?? null) !== before) await cascade(c.name, seen);
      }));
    };
    const dependent = components.filter((c) => c.reloadOptions && c.dependsOn?.length);
    const loadDependent = async () => {
      const done = new Set();
      const prefilled = data; // the answers to put back once each list has its options
      // parents first: a list waits until the lists it reads have loaded (a few rounds at most)
      for (let round = 0; round < dependent.length && done.size < dependent.length; round += 1) {
        const ready = dependent.filter((c) => !done.has(c) && c.dependsOn
          .every((n) => !dependent.some((d) => d.name === n && !done.has(d))));
        const batch = ready.length ? ready : dependent.filter((c) => !done.has(c)); // a loop: all
        // eslint-disable-next-line no-await-in-loop
        await Promise.all(batch.map(async (c) => {
          await reloadList(c);
          c.setValue(getPath(prefilled, c.name), { fromApi: true });
          done.add(c);
        }));
      }
    };
    if (dependent.length) await loadDependent();

    // what was loaded, to tell which fields the visitor changed (Send back: changed fields)
    const snapshot = (c) => (c.snapshot ? c.snapshot() : JSON.stringify(c.getValue() ?? null));
    let initial = new Map(components.map((c) => [c, snapshot(c)]));

    /* conditions (components and sections) */
    const valueOf = (name) => {
      if (isVisitorName(name)) return visitorValue(name);
      const c = components.find((x) => x.name === name);
      if (!c) return getPath(data, name);
      // a hidden field's answer doesn't count (it isn't sent either): only what was pre-filled
      return c.el.hidden ? getPath(data, name) : c.getValue();
    };
    const sectionConds = [...containers.values()]
      .filter((c) => c !== top && topOf(c) === top)
      .map((c) => ({ c, test: makeCondition(c.row.Conditions, c.row['Logical Operator']) }))
      .filter((s) => s.test);
    let wizards = []; // wizard sections of this form (wizard.js), refreshed with the rules
    const isHidden = (comp) => {
      let node = comp.section;
      while (node && node !== top) {
        if (node.el.hidden) return true;
        node = containers.get(node.parent);
      }
      return false;
    };
    const visibilityPass = () => {
      sectionConds.forEach(({ c, test }) => { c.el.hidden = !test(valueOf); });
      top.components.forEach((comp) => {
        const hidden = (comp.visibleWhen && !comp.visibleWhen(valueOf)) || isHidden(comp);
        comp.el.hidden = !!hidden;
        comp.controls.forEach((ctrl) => {
          const lockedChoice = comp.readonly && (ctrl.tagName === 'SELECT' || ['radio', 'checkbox'].includes(ctrl.type));
          ctrl.disabled = !!hidden || lockedChoice;
        });
      });
    };
    // hiding a field can change rules that read it: repeat until nothing changes (a few passes)
    const hiddenState = () => [
      ...sectionConds.map(({ c }) => c.el.hidden), ...top.components.map((c) => c.el.hidden),
    ].join();
    const updateVisibility = () => {
      for (let pass = 0, before = ''; pass < 5 && before !== hiddenState(); pass += 1) {
        before = hiddenState();
        visibilityPass();
      }
      wizards.forEach((w) => w.refresh());
    };
    const wizardContainers = [...containers.values()]
      .filter((c) => topOf(c) === top && /^wizard$/i.test(text(c.row.Display)));
    if (wizardContainers.length) {
      const { default: createWizard } = await import('./wizard.js');
      wizards = wizardContainers.map((c) => createWizard({
        container: c,
        components: top.components,
        syncAria,
        onStep: (info) => callHook(brand, 'onStep', info, hookCtx),
      })).filter(Boolean);
      form.fcWizards = wizards; // the builder preview drives them (step switcher)
    }
    updateVisibility();
    components.forEach((c) => c.validate());
    callHook(brand, 'onRender', form, hookCtx);

    /* submit availability: disabled until something changes, unless Submit Pristine Form */
    const pristineOk = isTrue(row['Submit Pristine Form']);
    let dirty = false;
    // a button with its own action doesn't wait for edits: it checks what it sends
    const setButtons = () => buttons.forEach((b) => {
      b.button.disabled = !b.action && !pristineOk && !dirty;
    });
    setButtons();

    // a submit makes the browser treat every field as tried; with buttons of their own, fields
    // outside what the button sends stay quiet (.is-fresh) unless the visitor edited them
    const edited = new WeakSet();
    const quietOutside = (scope) => components.forEach((c) => {
      c.el.classList.toggle('is-fresh', !scope.includes(c) && !edited.has(c));
    });

    const onEdit = (e) => {
      const comp = byControl.get(e.target);
      if (!comp) return;
      edited.add(comp);
      comp.el.classList.remove('is-fresh');
      dirty = true;
      setButtons();
      if (e.type === 'change') comp.applyTransform?.(); // rules see the final text (e.g. upper case)
      comp.validate();
      if (e.type === 'change') {
        updateVisibility();
        components.forEach((c) => c.validate());
        syncAria(e.target);
        if (comp.name && listsReading(comp.name).length) {
          cascade(comp.name).then(() => {
            updateVisibility();
            setButtons();
          });
        }
      } else if (e.target.hasAttribute('aria-invalid')) {
        syncAria(e.target);
      }
    };
    form.addEventListener('input', onEdit);
    form.addEventListener('change', onEdit);
    form.addEventListener('focusout', (e) => {
      const comp = byControl.get(e.target);
      if (!comp) return;
      comp.applyTransform?.();
      comp.validate();
      syncAria(e.target);
      // an asynchronous brand check runs now (not after the typing pause)
      comp.validateAsync?.().then(() => syncAria(e.target));
    });
    // inline messages replace the browser bubbles; focus the first invalid field
    let focusPending = false;
    form.addEventListener('invalid', (e) => {
      e.preventDefault();
      syncAria(e.target);
      if (!focusPending) {
        focusPending = true;
        e.target.focus();
        setTimeout(() => { focusPending = false; });
      }
    }, true);
    form.addEventListener('reset', () => {
      setTimeout(() => {
        components.forEach((c) => c.setValue(getPath(data, c.name), { fromApi: true }));
        dirty = false;
        setButtons();
        updateVisibility();
        if (dependent.length) loadDependent().then(updateVisibility);
      });
    });

    /* robot check (Captcha on the form row): before the first button */
    // the builder preview (and a test persona): nothing real is sent from there
    const inPreview = !!persona || window.location.pathname.startsWith('/tools/form-builder');
    const captchaId = captchaOf(row);
    const captcha = captchaId ? mountCaptcha({
      provider: captchaId,
      siteKey: siteSettings()[PROVIDERS[captchaId].keySetting],
      preview: inPreview, // a placeholder
    }) : null;
    /* Also send to (Email To, Sheet, Webhook): the submit service; it checks the robot token */
    const service = serviceFor(row, siteSettings());
    const usesService = !!(service.url || service.problem);
    if (captcha) {
      const first = buttons.find((b) => !b.el.hidden) || buttons[0];
      const wizardNav = first?.el.closest('.fc-wizard-nav');
      if (wizardNav) {
        // a wizard: above its Back / Next bar, shown with the last step's button only (a token
        // expires after a few minutes: it isn't asked for on step 1)
        wizardNav.before(captcha.el);
        const sync = () => {
          captcha.el.hidden = wizardNav.hidden || first.el.classList.contains('fc-wizard-wait');
        };
        sync();
        const watch = new MutationObserver(sync);
        watch.observe(first.el, { attributes: true, attributeFilter: ['class'] });
        watch.observe(wizardNav, { attributes: true, attributeFilter: ['hidden'] });
      } else if (first) first.el.before(captcha.el);
      else top.grid.append(captcha.el);
    }
    /** The robot check isn't done: say so (on the button and by the check), don't send. */
    const captchaStops = (b) => {
      const problem = captcha?.required ? captcha.problem() : '';
      if (!problem) return false;
      captcha.showProblem(problem);
      b?.setStatus(problem, true);
      return true;
    };
    const withCaptcha = (payload) => {
      if (captcha?.required && payload && typeof payload === 'object') {
        setPath(payload, text(row['Captcha Field']) || 'captchaToken', captcha.token());
      }
      return payload;
    };

    /** Send a save: GET as a query, else the Body Format; Request Headers; the sign-in token. */
    const send = async (url, method, payload) => {
      const { headers, format } = requestSettings(row, answers());
      const req = buildRequest({
        url, method, payload, format, headers, token: authToken(top),
      });
      try {
        return await request(req.url, req.init);
      } finally {
        captcha?.reset(); // a token is good for one send
      }
    };

    /* per-button actions (form-button.js `action`): an API of its own, part of the form's data */
    const scopeOf = (b) => {
      const { action } = b;
      if (!action || action.sends === 'all') return components;
      if (action.sends === 'fields') return components.filter((c) => action.fields.includes(c.name));
      const host = b.section?.el; // the section the button sits in
      return components.filter((c) => host && host.contains(c.el));
    };
    // fields a button sends on its own belong to it: the form's own save leaves them out
    const claimed = new Set(buttons.filter((b) => b.action && b.action.sends !== 'all').flatMap(scopeOf));
    if (claimed.size) {
      buttons.filter((b) => !b.action || b.action.sends === 'all').forEach((b) => { b.button.formNoValidate = true; });
    }
    const runAction = async (b) => {
      const act = b.action;
      const scope = scopeOf(b);
      quietOutside(scope);
      scope.forEach((c) => c.applyTransform?.());
      await Promise.all(scope.map((c) => c.validateAsync?.()));
      const invalid = scope.filter((c) => !c.validate());
      scope.forEach((c) => c.controls.forEach(syncAria));
      if (invalid.length) {
        invalid[0].controls[0]?.focus();
        b.setStatus('');
        return;
      }
      const base = act.base || inherited(top, 'API Base');
      const target = act.endpoint || text(row['Data Submission Endpoint']);
      const method = act.endpoint ? act.method : (text(row['Submit HTTP method']).toUpperCase() || 'POST');
      if (!target) {
        b.setStatus(msg('button-no-api'), true);
        return;
      }
      const sample = isSampleApi(base);
      if (persona && !sample) {
        b.setStatus(msg('preview-not-sent', { name: persona.label }));
        return;
      }
      if (requiresSignIn && !(sample ? sampleUser && sampleUser !== 'signed-out' : signedIn)) {
        b.setStatus(inherited(top, 'Sign-in Message') || msg('sign-in-send'));
        return;
      }
      let payload = {};
      scope.filter((c) => c.name && !isVisitorName(c.name) && !c.readonly && !c.el.hidden)
        .forEach((c) => setPath(payload, c.name, c.getValue()));
      const changed = callHook(brand, 'beforeSubmit', clone(payload), hookCtx);
      if (changed && typeof changed === 'object') payload = changed;
      delete payload.visitor; // never sent
      if (captchaStops(b)) return;
      withCaptcha(payload);
      b.button.disabled = true;
      try {
        const r = sample
          ? sampleSave(base, target, saveAs(), describeFiles(payload))
          : await send(`${base}${target}`, method, payload);
        callHook(brand, 'afterSubmit', { ok: r.ok, status: r.status, json: r.json }, hookCtx);
        if (r.status === 401) throw new Error(inherited(top, 'Sign-in Message') || msg('sign-in-send'));
        if (!r.ok) {
          const mapped = parseEqualsMap(row['Error Map']).find(({ key }) => key === String(r.json?.errorCode));
          throw new Error(mapped?.value || '');
        }
        b.setStatus(`${b.successTitle || msg('sent')}${sample ? msg('sample-kept') : ''}`);
        if (sample) b.showSent?.(describeFiles(payload)); // what it sent (never for a real API)
        // cleared fields start over: no messages until they are edited or sent again
        if (act.clear) {
          scope.forEach((c) => { c.setValue(null); edited.delete(c); c.el.classList.add('is-fresh'); });
        }
      } catch (err) {
        b.setStatus(err.message || text(row['Default Error Message']) || msg('save-failed'), true);
      } finally {
        b.button.disabled = false;
      }
    };

    // Enter in a field: the browser would use the form's first button, wherever it is. With
    // buttons of their own, use the button of the field's section (or a parent section's),
    // else the form's own save button
    if (buttons.some((b) => b.action)) {
      const usable = (b) => !b.el.hidden && !b.button.disabled && b.button.type === 'submit';
      const NO_ENTER = ['button', 'submit', 'reset', 'image', 'file'];
      form.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing) return;
        if (e.target.tagName !== 'INPUT' || NO_ENTER.includes(e.target.type)) return;
        const comp = byControl.get(e.target);
        if (!comp) return;
        const up = (node) => (node === top ? null : containers.get(node.parent));
        const chain = []; // the field's section, then its parents up to the form
        for (let node = comp.section; node; node = up(node)) chain.push(node);
        const pick = chain.map((n) => buttons.find((b) => b.section === n && usable(b)))
          .find(Boolean) || buttons.find((b) => !b.action && usable(b));
        e.preventDefault();
        if (pick) form.requestSubmit(pick.button);
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const button = buttons.find((b) => b.button === e.submitter) || buttons[0];
      if (button?.action) { // this button has its own action
        await runAction(button);
        return;
      }
      const own = components.filter((c) => !claimed.has(c)); // the form's own fields
      if (claimed.size) quietOutside(own);
      own.forEach((c) => c.applyTransform?.());
      await Promise.all(own.map((c) => c.validateAsync?.()));
      const invalid = own.filter((c) => !c.validate());
      // a button's own fields are checked by that button
      if (claimed.size) own.forEach((c) => c.controls.forEach(syncAria));
      else form.querySelectorAll('input, select, textarea').forEach(syncAria);
      if (invalid.length) {
        invalid[0].controls[0].focus();
        button?.setStatus('');
        return;
      }
      const submitEndpoint = text(row['Data Submission Endpoint']);
      const nextPage = text(row['Next Form Page']);
      /** Hand the chosen answers to the next form, then go there. */
      const continueToNext = () => {
        const carry = text(row['Carry Answers']);
        if (carry) {
          const wanted = /^all$/i.test(carry) ? null : new Set(carry.split(/[\s,]+/).filter(Boolean));
          const values = {};
          // files can't be carried to the next form (they stay on this page)
          components.filter((c) => c.name && !isVisitorName(c.name) && !c.el.hidden
            && c.kind !== 'form-file' && (!wanted || wanted.has(c.name)))
            .forEach((c) => { values[c.name] = c.getValue(); });
          writeCarry(top.id, values);
        }
        window.location.href = nextPage;
      };
      if (nextPage && !submitEndpoint && !usesService) { // a chain step without saving
        continueToNext();
        return;
      }
      if (!submitEndpoint && !usesService && wizards.some((w) => w.info().hasResult)) {
        // nothing is sent: a wizard still ends on its closing screen (quizzes, demos)
        wizards.forEach((w) => w.done());
        return;
      }
      const sample = isSampleApi(inherited(top, 'API Base'));
      // never send anything while previewing as a test persona (the sample API keeps its save)
      if (persona && (!sample || (!submitEndpoint && usesService))) {
        button?.setStatus(msg('preview-not-sent', { name: persona.label }));
        return;
      }
      if (requiresSignIn && !signedIn) {
        button?.setStatus(inherited(top, 'Sign-in Message') || msg('sign-in-save'));
        return;
      }
      if (!submitEndpoint && !usesService) return;

      // visitor values are never sent, whatever the sheet says
      const sendable = own.filter((c) => c.name && !isVisitorName(c.name)
        && !c.readonly && !c.el.hidden);
      const merged = clone(data);
      sendable.forEach((c) => setPath(merged, c.name, c.getValue()));
      const mode = text(row['Send back']).toLowerCase();
      let payload;
      if (/^form\s*fields$/.test(mode) || /^changed\s*fields$/.test(mode)) {
        payload = {};
        const changedOnly = /^changed/.test(mode);
        sendable.filter((c) => !changedOnly || snapshot(c) !== initial.get(c))
          .forEach((c) => setPath(payload, c.name, c.getValue()));
      } else payload = clone(merged); // everything loaded (the source's behaviour)
      data = merged;
      const dataPath = text(row['Submit Data Path']);
      if (dataPath && !isVisitorName(dataPath)) payload = getPath(payload, dataPath);
      if (text(row['Submit Data Name'])) payload = { [text(row['Submit Data Name'])]: payload };
      withoutVisitor(parseEqualsMap(row['Additional Payload Mapping'])).forEach(({ key, value }) => {
        const v = resolveSource(value, data);
        if (v !== undefined) setPath(payload, key, v);
      });
      const changed = callHook(brand, 'beforeSubmit', clone(payload), hookCtx);
      if (changed && typeof changed === 'object') payload = changed;
      if (payload && typeof payload === 'object') delete payload.visitor; // never sent
      // the service gets the form's own answers (not loaded data or payload mapping)
      const answersOnly = {};
      if (usesService) sendable.forEach((c) => setPath(answersOnly, c.name, c.getValue()));
      const toService = service.url && !inPreview;
      if (usesService && !inPreview && !service.url) {
        button?.setStatus(msg('service-missing'), true);
        return;
      }
      if (toService && fileBytes(answersOnly) > SERVICE_MAX_BYTES) {
        button?.setStatus(msg('service-too-large', { max: SERVICE_MAX_BYTES / 1048576 }), true);
        return;
      }
      if (captchaStops(button)) return;
      // a robot-check token is good once: with the service, the service checks it
      const captchaToken = captcha?.required ? captcha.token() : '';
      if (!usesService) withCaptcha(payload);

      buttons.forEach((b) => { b.button.disabled = true; });
      try {
        // the sample API keeps the save in this browser; the real API gets the request
        let r = { ok: true, status: 200, json: null };
        if (submitEndpoint) {
          r = sample
            ? sampleSave(inherited(top, 'API Base'), submitEndpoint, saveAs(), describeFiles(payload))
            : await send(
              `${inherited(top, 'API Base')}${submitEndpoint}`,
              text(row['Submit HTTP method']).toUpperCase() || 'POST',
              payload,
            );
        }
        // then Also send to (after the API saved: a failed save sends no email)
        let note = usesService && inPreview ? msg('service-preview') : '';
        if (r.ok && toService) {
          const req = serviceRequest(service.url, {
            form: formPathOf(source),
            formId: top.id,
            page: window.location.href.split('#')[0],
            data: answersOnly,
            captchaToken,
          });
          const got = await request(req.url, req.init);
          captcha?.reset();
          const out = serviceOutcome(got);
          if (!out.ok) {
            if (out.captcha) captcha?.showProblem(msg('captcha-required'));
            const bad = out.fields && components.find((c) => out.fields.includes(c.name));
            bad?.controls[0]?.focus();
            throw new Error(out.key === 'save-failed' ? '' : msg(out.key, out.vars));
          }
          if (out.key) note = ` ${msg(out.key, out.vars)}`;
        }
        if (r.status === 401) {
          signedIn = false;
          throw new Error(inherited(top, 'Sign-in Message') || msg('sign-in-save'));
        }
        callHook(brand, 'afterSubmit', { ok: r.ok, status: r.status, json: r.json }, hookCtx);
        if (!r.ok) {
          const mapped = parseEqualsMap(row['Error Map']).find(({ key }) => key === String(r.json?.errorCode));
          throw new Error(mapped?.value || '');
        }
        initial = new Map(components.map((c) => [c, snapshot(c)]));
        wizards.forEach((w) => w.done());
        dirty = false;
        button?.setStatus(`${button.successTitle || msg('saved')}${sample ? msg('sample-kept') : ''}${note}`);
        // what it sent (never shown for a real API)
        if (sample) button?.showSent?.(describeFiles(payload));
        if (nextPage) continueToNext();
        else if (text(row['Redirect URL'])) window.location.href = text(row['Redirect URL']);
        else if (isTrue(row['Refresh Page After Submit'])) window.location.reload();
        else if (isTrue(row['Clear Form After Submit'])) {
          data = {};
          components.forEach((c) => c.setValue(null));
        }
      } catch (err) {
        button?.setStatus(err.message || text(row['Default Error Message']) || msg('save-failed'), true);
      } finally {
        setButtons();
      }
    });
  }));

  /* persona badge (preview hosts only) and "couldn't load your details" */
  if (persona) {
    const badge = document.createElement('p');
    badge.className = 'fc-persona';
    badge.setAttribute('role', 'status');
    badge.textContent = msg('previewing-as', { name: persona.label });
    block.prepend(badge);
  } else if (visitor?.error && usesVisitor) {
    const p = document.createElement('p');
    p.className = 'fc-visitor-error';
    p.setAttribute('role', 'status');
    p.textContent = msg('load-failed');
    block.prepend(p);
  }

  /* signed-out / preview notice (once per block) */
  if (notice.dataset.mode && !persona) {
    const top = tops[0];
    notice.hidden = false;
    const p = document.createElement('p');
    p.textContent = inherited(top, 'Sign-in Message') || msg('sign-in-view');
    if (notice.dataset.mode === 'preview') {
      const strong = document.createElement('strong');
      strong.textContent = msg('preview-sample');
      p.prepend(strong);
    }
    notice.append(p);
    lines(inherited(top, 'Sign-in URL')).slice(0, 1).forEach((url) => {
      const a = document.createElement('a');
      a.href = url;
      a.className = 'fc-signin';
      a.textContent = msg('sign-in');
      notice.append(a);
    });
  }

  /* ---- in the page, or as a pop-up (Open As on the form row) ---- */
  if (tops[0] && /^pop-?up$/i.test(text(tops[0].row['Open As']))) {
    const { default: setupPopup } = await import('./popup.js');
    // the Form Builder preview shows it in place (preview.html: data-fc-popups="inline")
    setupPopup(block, tops[0].row, { inline: document.body.dataset.fcPopups === 'inline' });
  }
}
