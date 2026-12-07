/*
 * Form Builder — which site's CONTENT the app works on.
 *
 * Form Builder is one app for every site of the organisation (like AEM Scheduler): its code
 * (blocks, scripts, tools, styles, fonts, icons) always comes from this app's own site, while
 * everything a form reads from the site it belongs to (form sheets, sample API data, option lists,
 * test personas, the site's Form Builder sheet, pages) must come from the CHOSEN site.
 *
 * useContentSite() makes this window's fetch() send such same-origin content requests to the
 * chosen site:
 *   - inside Document Authoring (an author's token): its content API with the author's sign-in,
 *     so authors only ever reach sites they already have rights to;
 *   - otherwise: the site's preview (…aem.page), which needs that site to allow cross-site reads.
 * Code requests, other hosts and the organisation's brand sheet (APP_CONTENT) are never touched.
 * Used by the builder and by its preview iframe (the real form block keeps fetching relative
 * paths, as it does on the site itself).
 */
import { ORG_SETTINGS } from '../../blocks/form-container/brands/brands.js';

const CODE = /^\/(blocks|scripts|tools|styles|fonts|icons)\//;
// content of this app's own site, whichever site is chosen: the org brand sheet (also its local
// development copy, which has the same path)
const APP_CONTENT = new Set([ORG_SETTINGS.path]);
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

let target = null; // { org, site, ref, base, token, dev }
// development only: on localhost, a local dev server can stand in for the chosen site
const isLocal = () => /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
const LOCAL_SERVER = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;
const nativeFetch = window.fetch.bind(window);

/** The chosen site (or null when the app works on its own site). */
export const contentSite = () => target;

/** The chosen site's preview address, e.g. https://main--coaching-usta--org.aem.page. */
export function sitePreviewOrigin(t = target) {
  if (!t) return window.location.origin;
  return t.dev ? t.base : `https://${t.ref || 'main'}--${t.site}--${t.org}.aem.page`;
}

/** Where a same-origin content path of the chosen site really is, with what headers. */
export function contentRequest(path, search = '') {
  if (!target) return null;
  if (target.dev) return { url: `${target.base}${path}${search}`, headers: {} };
  if (target.token && target.base) {
    // the content API stores a page as /x.html (its .plain.html is the preview's rendering)
    const file = path.replace(/\.plain\.html$/i, '.html');
    return { url: `${target.base}${file}`, headers: { Authorization: `Bearer ${target.token}` } };
  }
  return { url: `${sitePreviewOrigin()}${path}${search}`, headers: {} };
}

/**
 * Work on another site's content: { org, site, ref?, base?, token? } (base = its content API
 * root, e.g. https://api.aem.live/org/sites/site/source). null = this app's own site again.
 */
export function useContentSite(t) {
  if (!t) { target = null; return; }
  if (!NAME.test(t.org || '') || !NAME.test(t.site || '')) throw new Error('Not a valid site.');
  const dev = !!t.dev && isLocal() && LOCAL_SERVER.test(t.base || '');
  target = {
    org: t.org,
    site: t.site,
    ref: NAME.test(t.ref || '') ? t.ref : 'main',
    base: t.base || '',
    token: dev ? '' : t.token || '',
    dev,
  };
}

window.fetch = (input, init = {}) => {
  if (!target) return nativeFetch(input, init);
  let url;
  try {
    url = new URL(typeof input === 'string' ? input : input.url, window.location.href);
  } catch {
    return nativeFetch(input, init);
  }
  // only this page's own http(s) paths: blob: / data: addresses (e.g. the preview's form) report
  // this page's origin too, but are in-browser data, never content
  const content = /^https?:$/.test(url.protocol) && url.origin === window.location.origin
    && !CODE.test(url.pathname) && !APP_CONTENT.has(url.pathname)
    && !/^\/(index\.html)?$/.test(url.pathname);
  if (!content || (init.method && init.method.toUpperCase() !== 'GET')) return nativeFetch(input, init);
  const req = contentRequest(url.pathname, url.search);
  return nativeFetch(req.url, {
    ...init,
    headers: { ...(init.headers || {}), ...req.headers },
    cache: init.cache || 'no-store',
  });
};
