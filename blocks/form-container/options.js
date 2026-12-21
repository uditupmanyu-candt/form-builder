/*
 * form-container option lists — where a dropdown's or a radio / checkbox group's choices come
 * from, shared by both components (and the Form Builder's checks).
 *
 * Columns (form-dropdown and form-options):
 *   Source          static (Options cell) | datasource (a sheet: Datasource cell) |
 *                   endpoint (an API: Reference Endpoint) | list (a registered list: List cell)
 *   Datasource      the sheet: a path on the site (/forms/lists/countries.json) or https URL
 *   Reference Endpoint  the API path, after the form's API Base (or an https URL)
 *   List            the ID of a row of the site settings' `lists` tab
 *   Request Method  GET (default) | POST (APIs only; sheets are always read with GET)
 *   Request Params  `name = value` lines; value as in Additional Payload Mapping: `store:field`
 *                   (another field's current answer), `urlParam:x`, `date:`, or plain text.
 *                   API: sent as query parameters (GET) or a JSON body (POST).
 *                   Sheet (and the sample API): only the rows whose column `name` equals the
 *                   value are offered (sheets can't be queried on the server).
 *                   A `store:` value that is empty = the list waits (shows nothing) until that
 *                   field is answered; when it changes the list reloads (cascading lists).
 *   Items Path      where the list is in the response (e.g. `results.items`); blank = the
 *                   response itself, or its `data` / `items` / `options`
 *   Label Path / Value Path  where each item's label / value is (e.g. `name`, `code`); blank =
 *                   guessed: Label / Value, id / value, code / name, label / value
 *   Cache Minutes   keep the response in this browser tab for so many minutes (session
 *                   storage); blank = this page only. Identical requests are made once.
 * When the request fails, the static Options (if any) are offered instead, with a line saying
 * so (message `options-failed`, or `options-failed-fallback` when Options stand in).
 * Sheets: Edge Delivery returns up to 1000 rows per request; longer sheets are read page by page
 * (up to MAX_SHEET_ROWS rows).
 */
import {
  getPath, normaliseOptions, parseEqualsMap, parseOptions, resolveSource, text,
} from './form-utils.js';
import { msg } from './messages.js';

/**
 * The line under a field when its choices couldn't be loaded (hidden otherwise). Linked to the
 * field's controls (aria-describedby) while shown, and announced politely.
 */
export function optionsNote(id) {
  const el = document.createElement('p');
  el.className = 'fc-options-note';
  el.id = `${id}-options-note`;
  el.hidden = true;
  el.setAttribute('aria-live', 'polite');
  return {
    el,
    show(result, spec, controls) {
      el.hidden = !result.error;
      el.textContent = result.error ? msg(spec.staticOptions.length ? 'options-failed-fallback' : 'options-failed') : '';
      controls.forEach((c) => {
        const ids = (c.getAttribute('aria-describedby') || '').split(' ').filter((x) => x && x !== el.id);
        if (result.error) ids.push(el.id);
        if (ids.length) c.setAttribute('aria-describedby', ids.join(' '));
        else c.removeAttribute('aria-describedby');
      });
    },
  };
}

export const MAX_SHEET_ROWS = 20000;
const PAGE = 1000;
const SOURCES = {
  static: 'static', datasource: 'datasource', sheet: 'datasource', endpoint: 'endpoint', api: 'endpoint', list: 'list',
};

/** The option-list settings of a dropdown / options row → spec. `lists`: { id: list row }. */
export function optionSpec(row, lists = {}) {
  const source = SOURCES[text(row.Source).toLowerCase()] || 'static';
  const spec = {
    source,
    kind: '',
    url: '',
    method: 'GET',
    params: parseEqualsMap(row['Request Params']),
    itemsPath: text(row['Items Path']),
    labelPath: text(row['Label Path']),
    valuePath: text(row['Value Path']),
    cacheMinutes: Math.max(0, Number(text(row['Cache Minutes'])) || 0),
    staticOptions: parseOptions(row.Options),
    listId: '',
    problem: '',
  };
  if (source === 'datasource') Object.assign(spec, { kind: 'sheet', url: text(row.Datasource) });
  if (source === 'endpoint') Object.assign(spec, { kind: 'api', url: text(row['Reference Endpoint']) });
  if (source === 'list') {
    spec.listId = text(row.List);
    const list = lists[spec.listId.toLowerCase()];
    if (!list) spec.problem = spec.listId ? `no list "${spec.listId}" in the lists tab` : 'no list picked';
    else {
      Object.assign(spec, {
        kind: /^api$/i.test(text(list.Source)) ? 'api' : 'sheet',
        url: text(list.URL),
        // the field's own paths win over the list's
        itemsPath: spec.itemsPath || text(list['Items Path']),
        labelPath: spec.labelPath || text(list['Label Path']),
        valuePath: spec.valuePath || text(list['Value Path']),
      });
    }
  }
  if (spec.kind === 'api' && /^post$/i.test(text(row['Request Method']))) spec.method = 'POST';
  if (spec.kind && !spec.url && !spec.problem) spec.problem = 'no address';
  // fields whose answers the request reads: the list reloads when they change
  spec.depends = spec.params.map((p) => p.value.match(/^store:\s*(.+)$/)?.[1]?.trim()).filter(Boolean);
  return spec;
}

/** The params with their values now: [[name, value]]; null when a store: value is still empty. */
export function resolveParams(spec, values) {
  const out = [];
  const ready = spec.params.every(({ key, value }) => {
    const v = resolveSource(value, values);
    const empty = v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
    if (empty && /^store:/.test(value)) return false;
    if (!empty) out.push([key, Array.isArray(v) ? v.join(',') : String(v)]);
    return true;
  });
  return ready ? out : null;
}

const asList = (json) => (Array.isArray(json)
  ? json : (json?.data || json?.items || json?.options || []));

/** Only the rows whose column equals the param's value (sheets, the sample API). */
export function filterRows(rows, params) {
  if (!params.length) return rows;
  const want = params.map(([k, v]) => [k, v.trim().toLowerCase()]);
  return rows.filter((r) => r && typeof r === 'object'
    && want.every(([k, v]) => String(getPath(r, k) ?? '').trim().toLowerCase() === v));
}

/** A response → [{ label, value }], using the spec's paths (else the usual guesses). */
export function extractOptions(json, spec, params = [], filter = false) {
  const custom = spec.itemsPath || spec.labelPath || spec.valuePath;
  if (!custom && !(filter && params.length)) return normaliseOptions(json); // as before
  let items = spec.itemsPath ? getPath(json, spec.itemsPath) : asList(json);
  if (!Array.isArray(items)) items = [];
  if (filter) items = filterRows(items, params);
  if (!spec.labelPath && !spec.valuePath) return normaliseOptions(items);
  return items.map((item) => {
    if (item === null || typeof item !== 'object') return { label: String(item), value: String(item) };
    const value = getPath(item, spec.valuePath || spec.labelPath);
    const label = getPath(item, spec.labelPath || spec.valuePath);
    return { label: String(label ?? value ?? ''), value: value ?? '' };
  }).filter((o) => o.value !== undefined && o.value !== null && String(o.value) !== '')
    .map((o) => ({ label: o.label, value: String(o.value) }));
}

/** A sheet's JSON, every page of it (Edge Delivery returns 1000 rows unless asked for more). */
export async function fetchSheetAll(url, fetchJson) {
  const first = await fetchJson(url);
  if (!first || !Array.isArray(first.data)) return first;
  const total = Math.min(Number(first.total) || 0, MAX_SHEET_ROWS);
  const data = [...first.data];
  const sep = url.includes('?') ? '&' : '?';
  for (let pages = 0; data.length < total && pages < MAX_SHEET_ROWS / PAGE; pages += 1) {
    // eslint-disable-next-line no-await-in-loop
    const next = await fetchJson(`${url}${sep}offset=${data.length}&limit=${PAGE}`);
    if (!Array.isArray(next?.data) || !next.data.length) break;
    data.push(...next.data);
  }
  return {
    ...first, data, offset: 0, limit: data.length,
  };
}

/* ---- cache: identical requests once per page; Cache Minutes = this tab too ---- */
const inFlight = new Map();
const STORE = 'fc-options:';

function fromStore(key, minutes) {
  if (!minutes) return undefined;
  try {
    const hit = JSON.parse(sessionStorage.getItem(STORE + key) || 'null');
    return hit && Date.now() - hit.t < minutes * 60000 ? hit.json : undefined;
  } catch {
    return undefined;
  }
}

function toStore(key, json) {
  try {
    sessionStorage.setItem(STORE + key, JSON.stringify({ t: Date.now(), json }));
  } catch { /* storage full or blocked: this page only */ }
}

/** One cached request: `load()` runs once per key; a failure (null) isn't kept. */
export function cached(key, minutes, load) {
  const stored = fromStore(key, minutes);
  if (stored !== undefined) return Promise.resolve(stored);
  if (!inFlight.has(key)) {
    const p = Promise.resolve().then(load).then((json) => {
      if (json === null || json === undefined) inFlight.delete(key);
      else if (minutes) toStore(key, json);
      return json ?? null;
    }, () => {
      inFlight.delete(key);
      return null;
    });
    inFlight.set(key, p);
  }
  return inFlight.get(key);
}

/** Forget every cached list (tests, the builder preview). */
export function clearOptionCache() {
  inFlight.clear();
}

/**
 * The options for a spec now.
 * @param {object} spec        optionSpec()
 * @param {object} ctx         { request({ kind, url, method, params }) →
 *                             Promise<{ json, filter }> }
 * @param {object} values      the form's current answers ({ name: value }, dots nest)
 * @returns {Promise<{ options, error, waiting }>}
 */
export async function loadOptions(spec, ctx, values = {}) {
  // static; a sheet / API without an address quietly uses the Options (as it always did); a
  // list that isn't registered says so
  if (spec.source === 'static' || spec.problem) {
    return { options: spec.staticOptions, error: spec.source === 'list', waiting: false };
  }
  const params = resolveParams(spec, values);
  if (!params) return { options: [], error: false, waiting: true };
  // a sheet is read once and filtered here per request; an API is asked per set of params
  const key = spec.kind === 'sheet' ? `sheet ${spec.url}`
    : `${spec.kind} ${spec.method} ${spec.url} ${JSON.stringify(params)}`;
  // kept with the response: whether its rows are filtered here (sheets, the sample API)
  const hit = await cached(key, spec.cacheMinutes, async () => {
    const r = await ctx.request({
      kind: spec.kind, url: spec.url, method: spec.method, params,
    });
    return r?.json === null || r?.json === undefined ? null : { json: r.json, filter: !!r.filter };
  });
  if (!hit) return { options: spec.staticOptions, error: true, waiting: false };
  const filter = hit.filter || spec.kind === 'sheet';
  return { options: extractOptions(hit.json, spec, params, filter), error: false, waiting: false };
}
