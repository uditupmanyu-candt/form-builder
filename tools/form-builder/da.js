/*
 * Form Builder — Document Authoring access, shared by the builder app and the editor's
 * "Forms" library plugin. Uses the signed-in author's token from the DA App SDK; nothing is
 * stored in the code. Outside Document Authoring `connect()` returns null.
 */
import { rows, serialize, text } from './model.js';
import { TYPES } from './schema.js';

const SDK_URL = 'https://da.live/nx/utils/sdk.js';
const SOURCE = 'https://admin.da.live/source';
const LIST = 'https://admin.da.live/list';
const ADMIN = 'https://admin.hlx.page';

/** Default folder for new forms (authors can change it). */
export const FORMS_FOLDER = '/drafts/udit/form';

export const STARTERS = [
  { id: 'blank', label: 'Blank', description: 'An empty form. Add fields, sections and a button with + Add.' },
  { id: 'contact', label: 'Contact', description: 'Name, email, topic, message; phone and call-back day when "Phone" is chosen.' },
  { id: 'registration', label: 'Registration', description: 'Attendee details, in-person or virtual, travel, sessions, age check.' },
  { id: 'survey', label: 'Survey', description: 'Rating with follow-up questions, plus newsletter preferences.' },
];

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

export async function loadStarter(id) {
  if (id === 'blank') return blankWorkbook();
  const resp = await fetch(`/tools/form-builder/starters/${id}.json`);
  if (!resp.ok) throw new Error(`Could not load the ${id} starter.`);
  return resp.json();
}

/** Connect to Document Authoring (inside its app/library iframe). */
export async function connect(timeoutMs = 8000) {
  if (window.self === window.top) return null;
  try {
    const { default: sdk } = await import(SDK_URL);
    const timeout = new Promise((_, reject) => { setTimeout(() => reject(new Error('timeout')), timeoutMs); });
    const { context, token, actions } = await Promise.race([sdk, timeout]);
    if (!context?.org || !context?.repo || !token) return null;
    return {
      org: context.org, repo: context.repo, token, context, actions,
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

export function isFormWorkbook(json) {
  return Object.keys(json || {}).some((k) => k.replace(/[\s_]+/g, '-').toLowerCase() === 'form-container');
}

/** The branch this code is served from: feature-form-poc--site--org.aem.page → feature-form-poc. */
export function codeRef() {
  const m = window.location.hostname.match(/^([^.]+?)--[^.]+--[^.]+\.aem\.(page|live)$/);
  return m ? m[1] : '';
}

export function client({ org, repo, token }) {
  const auth = { Authorization: `Bearer ${token}` };
  const url = (path, ext = 'json') => `${SOURCE}/${org}/${repo}${path}.${ext}`;
  return {
    org,
    repo,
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
      const body = new FormData();
      const json = JSON.stringify(serialize(workbook, TAB_COLUMNS));
      body.append('data', new Blob([json], { type: 'application/json' }));
      const resp = await fetch(url(path), { method: 'POST', headers: auth, body });
      if (resp.status === 401 || resp.status === 403) throw new Error('You don\'t have permission to save here.');
      if (!resp.ok) throw new Error(`Save failed (${resp.status}).`);
      return JSON.parse(json);
    },
    /**
     * Preview one file (page or sheet) on the preview site (…aem.page). Never publishes.
     * `path` is the file's path: /folder/page (pages) or /folder/sheet.json (sheets).
     */
    async preview(path, ref = codeRef() || 'main') {
      let resp;
      try {
        resp = await fetch(`${ADMIN}/preview/${org}/${repo}/${ref}${path}`, { method: 'POST', headers: auth });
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
      const resp = await fetch(`${LIST}/${org}/${repo}${folder}`, { headers: auth });
      if (resp.status === 404) return [];
      if (!resp.ok) throw new Error(`Could not list ${folder} (${resp.status}).`);
      const items = await resp.json();
      return (Array.isArray(items) ? items : [])
        .map((i) => ({
          path: String(i.path || '').replace(`/${org}/${repo}`, '').replace(/\.[a-z]+$/i, ''),
          ext: i.ext || '',
          name: i.name || '',
        }))
        .filter((i) => i.path);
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

/** Link that opens the Form Builder (inside Document Authoring) on a form. */
export function builderUrl({ org, repo }, path, page = '') {
  const ref = codeRef();
  const params = new URLSearchParams();
  if (ref && ref !== 'main') params.set('ref', ref);
  params.set('form', path);
  if (page) params.set('page', page);
  return `https://da.live/app/${org}/${repo}/tools/form-builder?${params}`;
}

/** What the page editor inserts: the form block with the sheet path as a real link. */
export function blockHtml(path) {
  const href = `${path}.json`;
  const a = document.createElement('a');
  a.href = href;
  a.textContent = href;
  return `<table><tbody><tr><td><p>form-container</p></td></tr><tr><td><p>${a.outerHTML}</p></td></tr></tbody></table>`;
}
