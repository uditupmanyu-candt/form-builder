/*
 * Form Builder — Document Authoring access, shared by the builder app and the editor's
 * "Forms" library plugin. Uses the signed-in author's token from the DA App SDK; nothing is
 * stored in the code. Outside Document Authoring `connect()` returns null.
 */
import { serialize, text } from './model.js';
import { TYPES } from './schema.js';

const SDK_URL = 'https://da.live/nx/utils/sdk.js';
const SOURCE = 'https://admin.da.live/source';
const LIST = 'https://admin.da.live/list';

/** Default folder for new forms (authors can change it). */
export const FORMS_FOLDER = '/drafts/udit/form';

export const STARTERS = [
  { id: 'contact', label: 'Contact', description: 'Name, email, topic, message; phone and call-back day when "Phone" is chosen.' },
  { id: 'registration', label: 'Registration', description: 'Attendee details, in-person or virtual, travel, sessions, age check.' },
  { id: 'survey', label: 'Survey', description: 'Rating with follow-up questions, plus newsletter preferences.' },
];

/** Columns per tab, so an emptied tab keeps its headings when saved. */
export const TAB_COLUMNS = {
  ...Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, t.columns])),
  order: ['Container', 'Component', 'ID', 'Desktop Cols', 'Tablet Cols', 'Mobile Cols'],
};

export async function loadStarter(id) {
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

/** The branch this code is served from: feature-form-poc--site--org.aem.page → feature-form-poc. */
export function codeRef() {
  const m = window.location.hostname.match(/^([^.]+?)--[^.]+--[^.]+\.aem\.(page|live)$/);
  return m ? m[1] : '';
}

/** Link that opens the Form Builder (inside Document Authoring) on a form. */
export function builderUrl({ org, repo }, path) {
  const ref = codeRef();
  const params = new URLSearchParams();
  if (ref && ref !== 'main') params.set('ref', ref);
  params.set('form', path);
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
