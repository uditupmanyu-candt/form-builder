/*
 * Form Builder — Document Authoring access, shared by the builder app and the editor's
 * "Forms" library plugin. Uses the signed-in author's token from the DA App SDK; nothing is
 * stored in the code. Outside Document Authoring `connect()` returns null.
 */
import { rows, serialize, text } from './model.js';
import { TYPES } from './schema.js';
import { BUILT_IN_STARTERS, DEFAULT_FOLDER } from './config.js';

const SDK_URL = 'https://da.live/nx/utils/sdk.js';
const SOURCE = 'https://admin.da.live/source';
const LIST = 'https://admin.da.live/list';
const ADMIN = 'https://admin.hlx.page';
const API = 'https://api.aem.live';

/**
 * Where the site's content lives, read from its site configuration (never from fstab.yaml).
 * 'da'      → classic Document Authoring (admin.da.live)
 * 'helix6'  → AEM source API (api.aem.live/{org}/sites/{site}/source),
 *             e.g. content source type "sourcebus"
 */
export async function contentBackend({ org, repo, token }) {
  const auth = token ? { Authorization: `Bearer ${token}` } : {};
  const isHelix6 = (type, url) => type === 'sourcebus' || String(url || '').startsWith(`${API}/`);
  try {
    const resp = await fetch(`${ADMIN}/sidekick/${org}/${repo}/main/config.json`, { headers: auth, cache: 'no-store' });
    if (resp.ok) {
      const cfg = await resp.json();
      return isHelix6(cfg.contentSourceType, cfg.contentSourceUrl) ? 'helix6' : 'da';
    }
  } catch { /* try the site config next */ }
  try {
    // protected sites can refuse the sidekick config: the site config answers for signed-in admins
    const resp = await fetch(`${API}/${org}/sites/${repo}/config.json`, { headers: auth, cache: 'no-store' });
    if (resp.ok) {
      const source = (await resp.json())?.content?.source || {};
      return isHelix6(source.type, source.url) ? 'helix6' : 'da';
    }
  } catch { /* fall back to classic Document Authoring */ }
  return 'da';
}

/** Default folder for new forms (a site's config sheet can change it, see config.js). */
export const FORMS_FOLDER = DEFAULT_FOLDER;

/** The built-in starters: just Blank (the site's presets tab lists the form sheets). */
export const STARTERS = BUILT_IN_STARTERS;

/** Columns per tab, so an emptied tab keeps its headings when saved. */
export const TAB_COLUMNS = {
  ...Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, t.columns])),
  order: ['Container', 'Component', 'ID', 'Desktop Cols', 'Tablet Cols', 'Mobile Cols'],
};

const SHEET_TABS = ['form-container', 'form-text', 'form-dropdown', 'form-options', 'form-date', 'form-button', 'order'];
const NOT_CONNECTED = 'This form is not connected yet: entries are not sent anywhere.';

/** A completely blank form: the 7 tabs, and only the form row itself. */
export function blankWorkbook() {
  const wb = {};
  SHEET_TABS.forEach((t) => {
    wb[t] = {
      total: 0, offset: 0, limit: 0, data: [], ':colWidths': [],
    };
  });
  const form = Object.fromEntries(TAB_COLUMNS['form-container'].map((c) => [c, '']));
  Object.assign(form, {
    ID: 'form',
    'Get data from': 'none',
    'Sign-in Message': NOT_CONNECTED,
    'Desktop Grid Columns': '12',
    'Tablet Grid Columns': '12',
    'Mobile Grid Columns': '12',
  });
  wb['form-container'].data.push(form);
  wb['form-container'].total = 1;
  wb['form-container'].limit = 1;
  Object.assign(wb, { ':names': [...SHEET_TABS], ':version': 3, ':type': 'multi-sheet' });
  return wb;
}

export function isFormWorkbook(json) {
  return Object.keys(json || {}).some((k) => k.replace(/[\s_]+/g, '-').toLowerCase() === 'form-container');
}

/** The one starter in the code: Blank. Every other preset is a form sheet in content. */
export async function loadStarter(id) {
  if (id === 'blank') return blankWorkbook();
  throw new Error(`There is no built-in "${id}" starter: presets are form sheets in the site's content.`);
}

/**
 * The workbook a preset starts from: a built-in starter (`starter:<id>`) or any form in
 * content (`/forms/presets/x`), read with `getSheet` (the builder's reader).
 */
export async function loadPreset(preset, getSheet) {
  const starter = String(preset?.source || '').match(/^starter:([a-z0-9-]+)$/i);
  if (starter) return loadStarter(starter[1].toLowerCase());
  const json = await getSheet(preset.source);
  if (!isFormWorkbook(json)) throw new Error(`The preset "${preset.label}" (${preset.source}.json) is not a form.`);
  return json;
}

/** Connect to Document Authoring (inside its app/library iframe). */
export async function connect(timeoutMs = 8000) {
  if (window.self === window.top) return null;
  try {
    const { default: sdk } = await import(SDK_URL);
    const timeout = new Promise((_, reject) => { setTimeout(() => reject(new Error('timeout')), timeoutMs); });
    const { context, token, actions } = await Promise.race([sdk, timeout]);
    if (!context?.org || !context?.repo || !token) return null;
    const backend = await contentBackend({ org: context.org, repo: context.repo, token });
    return {
      org: context.org, repo: context.repo, token, context, actions, backend,
    };
  } catch {
    return null;
  }
}

/** Accepts /path, /path.json, or a da.live sheet/edit URL; returns /path (no extension). */
export function normalisePath(input) {
  let p = text(input);
  const hash = p.match(/#\/[^/]+\/[^/]+(\/.*)$/); // https://da.live/sheet#/org/repo/path
  if (hash) [, p] = hash;
  else if (/^https?:/i.test(p)) {
    try { p = new URL(p).pathname; } catch { /* keep as typed */ }
  }
  p = p.replace(/\.(json|html)$/i, '').replace(/\/+$/, '').replace(/\/{2,}/g, '/');
  return p.startsWith('/') ? p : `/${p}`;
}

/** A safe file name from a form name: "Coach sign-up!" → "coach-sign-up". */
export const fileName = (name) => text(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

// An Edge Delivery host of this code: <ref>--<site>--<org>.aem.page|live, or Document
// Authoring's preview proxy, which serves library panels (and apps) from
// <ref>--<site>--<org>.preview.da.live (stage: .stage-preview.da.live)
const CODE_HOST = /^([^.]+?)--([^.]+?)--[^.]+\.(aem\.(page|live)|(stage-)?preview\.da\.live)$/;
/** The site Form Builder itself lives in (this repo, uditupmanyu-candt/form-builder). */
const APP_SITE = 'form-builder';

/** The branch this code is served from: feature-form-poc--site--org.aem.page → feature-form-poc. */
export function codeRef() {
  return window.location.hostname.match(CODE_HOST)?.[1] || '';
}

/** The site this code is served from (the app's own): main--form-builder--org → form-builder. */
export function codeSite() {
  return window.location.hostname.match(CODE_HOST)?.[2] || '';
}

/** The organisation's sites (names), for the app's Site field; [] when they can't be listed. */
export async function listSites(org, token) {
  try {
    const resp = await fetch(`${API}/${org}/sites`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
    if (!resp.ok) return [];
    const json = await resp.json();
    return (json.sites || []).map((s) => text(s.name)).filter(Boolean).sort();
  } catch {
    return [];
  }
}

/**
 * Read/write access to the site's sheets. `backend` comes from contentBackend():
 * classic Document Authoring (admin.da.live) or the AEM source API (api.aem.live).
 */
export function client({
  org, repo, token, backend = 'da', contentRef = '',
}) {
  const auth = { Authorization: `Bearer ${token}` };
  const helix6 = backend === 'helix6';
  const base = helix6 ? `${API}/${org}/sites/${repo}/source` : `${SOURCE}/${org}/${repo}`;
  const url = (path, ext = 'json') => `${base}${path}.${ext}`;
  /** Save a JSON file: the AEM source API takes the raw body, Document Authoring a form upload. */
  const write = (path, json) => {
    if (helix6) {
      return fetch(url(path), { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: json });
    }
    const body = new FormData();
    body.append('data', new Blob([json], { type: 'application/json' }));
    return fetch(url(path), { method: 'POST', headers: auth, body });
  };
  /** Folder listing in one shape for both APIs: { path (no extension), ext, name }. */
  const listItems = async (folder) => {
    if (!helix6) {
      const resp = await fetch(`${LIST}/${org}/${repo}${folder}`, { headers: auth });
      if (resp.status === 404) return [];
      if (!resp.ok) throw new Error(`Could not list ${folder} (${resp.status}).`);
      const items = await resp.json();
      return (Array.isArray(items) ? items : []).map((i) => ({
        path: String(i.path || '').replace(`/${org}/${repo}`, '').replace(/\.[a-z]+$/i, ''),
        ext: i.ext || '',
        name: i.name || '',
        modified: i.lastModified ? new Date(i.lastModified) : null,
      }));
    }
    const dir = folder === '/' ? '/' : `${folder}/`;
    const resp = await fetch(`${base}${dir}`, { headers: auth, cache: 'no-store' });
    if (resp.status === 404) return [];
    if (!resp.ok) throw new Error(`Could not list ${folder} (${resp.status}).`);
    const items = await resp.json();
    return (Array.isArray(items) ? items : []).map((i) => {
      const raw = String(i.name || '').replace(/\/$/, ''); // folders end with "/"
      const m = String(i.name || '').endsWith('/') ? null : raw.match(/^(.*)\.([a-z0-9]+)$/i);
      const name = m ? m[1] : raw;
      const modified = i['last-modified'] ? new Date(i['last-modified']) : null;
      return {
        path: name ? `${dir}${name}` : '', ext: m ? m[2].toLowerCase() : '', name, modified,
      };
    });
  };
  return {
    org,
    repo,
    backend,
    base, // the content API root of this site (content.js sends the app's content reads here)
    async getSheet(path) {
      const resp = await fetch(url(path), { headers: auth, cache: 'no-store' });
      if (resp.status === 404) throw new Error('No sheet at this path.');
      if (resp.status === 401 || resp.status === 403) throw new Error('You don\'t have access to this sheet.');
      if (!resp.ok) throw new Error(`Could not load the sheet (${resp.status}).`);
      return resp.json();
    },
    async exists(path) {
      const resp = await fetch(url(path), { method: 'HEAD', headers: auth, cache: 'no-store' });
      if (resp.status === 404) return false;
      if (resp.ok) return true;
      // some setups don't answer HEAD: fall back to GET
      const get = await fetch(url(path), { headers: auth, cache: 'no-store' });
      if (get.status === 404) return false;
      if (!get.ok) throw new Error(`Could not check ${path}.json (${get.status}).`);
      return true;
    },
    /** Write a workbook in the exact sheet format (same tabs, columns and order). */
    async putSheet(path, workbook) {
      const json = JSON.stringify(serialize(workbook, TAB_COLUMNS));
      const resp = await write(path, json);
      if (resp.status === 401 || resp.status === 403) throw new Error('You don\'t have permission to save here.');
      if (!resp.ok) throw new Error(`Save failed (${resp.status}).`);
      return JSON.parse(json);
    },
    /**
     * Preview one file (page or sheet) on the preview site (…aem.page). Never publishes.
     * `path` is the file's path: /folder/page (pages) or /folder/sheet.json (sheets).
     */
    async preview(path, ref = contentRef || codeRef() || 'main') {
      // AEM source API sites preview main through the newer admin API (the address their status
      // links to: admin.hlx.page can miss their content right after a site switches to it);
      // other branches and Document Authoring sites keep admin.hlx.page
      const endpoint = helix6 && ref === 'main'
        ? `${API}/${org}/sites/${repo}/preview${path}`
        : `${ADMIN}/preview/${org}/${repo}/${ref}${path}`;
      let resp;
      try {
        resp = await fetch(endpoint, { method: 'POST', headers: auth });
      } catch {
        return { ok: false, message: 'Could not reach the preview service.' };
      }
      if (resp.ok) return { ok: true };
      const reason = resp.headers.get('x-error') || '';
      const message = {
        401: 'You are not signed in for previewing.',
        403: 'You don\'t have permission to preview this.',
        404: 'Not found in Document Authoring.',
      }[resp.status] || `Preview failed (${resp.status})${reason ? `: ${reason}` : ''}.`;
      return { ok: false, status: resp.status, message };
    },
    async list(folder) {
      return (await listItems(folder)).filter((i) => i.path);
    },
  };
}

/**
 * The other sheets a form needs on the preview site: option lists (dropdown "Datasource")
 * and sample data ("Preview Data"). Only same-site paths (starting with /) are returned.
 * → [{ path: '/forms/data/us-states.json', why: 'Options for "State"' }]
 */
export function sheetDependencies(wb) {
  const out = new Map();
  const add = (value, why) => {
    const v = text(value);
    if (!v.startsWith('/') || v.startsWith('//')) return;
    const path = v.split(/[?#]/)[0];
    if (!out.has(path)) out.set(path, why);
  };
  rows(wb, 'form-dropdown').forEach((r) => {
    if (/^datasource$/i.test(text(r.Source))) add(r.Datasource, `Options for "${text(r.Title) || text(r.ID)}"`);
  });
  rows(wb, 'form-container').forEach((r) => add(r['Preview Data'], 'Sample data (shown while signed out)'));
  return [...out].map(([path, why]) => ({ path, why }));
}

/**
 * Link that opens the Form Builder (inside Document Authoring) on a form of a site. The app is
 * one for the whole organisation: it opens from the site this code is served from (form-builder)
 * and works on `repo` (the site the form belongs to).
 */
export function builderUrl({ org, repo }, path, page = '') {
  const ref = codeRef();
  // the app's own site; on an address that doesn't name it, still this app (never the edited
  // site, which has no Form Builder of its own)
  const app = codeSite() || APP_SITE;
  const params = new URLSearchParams();
  if (ref && ref !== 'main') params.set('ref', ref);
  if (app !== repo) params.set('site', repo);
  params.set('form', path);
  if (page) params.set('page', page);
  return `https://da.live/app/${org}/${app}/tools/form-builder?${params}`;
}

/** What the page editor inserts: the form block with the sheet path as a real link. */
export function blockHtml(path) {
  const href = `${path}.json`;
  const a = document.createElement('a');
  a.href = href;
  a.textContent = href;
  return `<table><tbody><tr><td><p>form-container</p></td></tr><tr><td><p>${a.outerHTML}</p></td></tr></tbody></table>`;
}
