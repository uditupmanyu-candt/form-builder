/*
 * form-container site config — the parts of the site's Form Builder settings sheet
 * (/configs/form-builder.json) the block itself needs, read once per page:
 *   messages  key | value   rewording / translation of the block's own texts (messages.js)
 *   settings  key | value   default-country (phone checks; blank = US)
 *   lists     ID | Label | Source (sheet | api) | URL | Items Path | Label Path | Value Path |
 *             Owner         registered option lists (options.js: Source = list)
 * A missing or unreadable sheet is fine: the defaults apply. In the Form Builder preview the
 * request goes to the chosen site's content (tools/form-builder/content.js).
 */
import { setMessages } from './messages.js';

export const SITE_CONFIG_PATH = '/configs/form-builder.json';

const rowsOf = (json, tab) => (Array.isArray(json?.[tab]?.data) ? json[tab].data : []);

/** The lists tab as { id (lower case): row }; rows without an ID are skipped. */
export function listsOf(json) {
  const out = {};
  rowsOf(json, 'lists').forEach((r) => {
    const id = String(r?.ID ?? '').trim().toLowerCase();
    if (id && !out[id]) out[id] = r;
  });
  return out;
}

/** The settings tab as { key: value } (keys lower case). */
export function settingsOf(json) {
  const out = {};
  rowsOf(json, 'settings').forEach((r) => {
    const key = String(r?.key ?? r?.Key ?? '').trim().toLowerCase();
    if (key) out[key] = String(r?.value ?? r?.Value ?? '').trim();
  });
  return out;
}

let configPromise;
let current = { settings: {}, lists: {} };

/** Load (once) and apply the site config. Resolves to { settings, lists }. Never rejects. */
export function loadSiteConfig(fetchImpl = (url) => fetch(url)) {
  if (!configPromise) {
    configPromise = Promise.resolve()
      .then(() => fetchImpl(SITE_CONFIG_PATH))
      .then((r) => (r?.ok ? r.json() : null))
      .catch(() => null)
      .then((json) => {
        setMessages(rowsOf(json, 'messages'));
        current = { settings: settingsOf(json), lists: listsOf(json) };
        return current;
      });
  }
  return configPromise;
}

/** The site settings loaded so far ({} before loadSiteConfig() resolved). */
export const siteSettings = () => current.settings;

/** The site's registered option lists loaded so far ({ id: row }). */
export const siteLists = () => current.lists;
