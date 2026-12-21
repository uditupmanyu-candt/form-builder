/*
 * form-container site config — the parts of the site's Form Builder settings sheet
 * (/configs/form-builder.json) the block itself needs, read once per page:
 *   messages  key | value   rewording / translation of the block's own texts (messages.js)
 *   settings  key | value   default-country (phone checks; blank = US)
 * A missing or unreadable sheet is fine: the defaults apply. In the Form Builder preview the
 * request goes to the chosen site's content (tools/form-builder/content.js).
 */
import { setMessages } from './messages.js';

export const SITE_CONFIG_PATH = '/configs/form-builder.json';

const rowsOf = (json, tab) => (Array.isArray(json?.[tab]?.data) ? json[tab].data : []);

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
let current = { settings: {} };

/** Load (once) and apply the site config. Resolves to { settings }. Never rejects. */
export function loadSiteConfig(fetchImpl = (url) => fetch(url)) {
  if (!configPromise) {
    configPromise = Promise.resolve()
      .then(() => fetchImpl(SITE_CONFIG_PATH))
      .then((r) => (r?.ok ? r.json() : null))
      .catch(() => null)
      .then((json) => {
        setMessages(rowsOf(json, 'messages'));
        current = { settings: settingsOf(json) };
        return current;
      });
  }
  return configPromise;
}

/** The site settings loaded so far ({} before loadSiteConfig() resolved). */
export const siteSettings = () => current.settings;
