/**
 * Visitor sign-in for the form-container block — a copy of scripts/usta-account.js (which the
 * `form` block keeps using unchanged), plus the token itself and 401 handling.
 *
 * USTA visitors sign in through the USTA identity provider (account.usta.com) from the source
 * site's own scripts: they store an access + refresh token for the public client id below in
 * localStorage on the origin that completed the sign-in. Until that sign-in runs on the Edge
 * Delivery hosts (the "Phase 2" sign-in work, see MIGRATION.md "DYNAMIC & LOGIN-DEPENDENT
 * CONTENT"), there are no tokens here, so every visitor is signed out.
 *
 * A 401 from any API that used the token marks the visitor signed out for the rest of the
 * page view (markSignedOut). The tokens themselves are never deleted: the sign-in provider owns
 * them. Nothing here is secret: the client id is the source's public IdP configuration.
 */
const SOURCE_ORIGIN = 'https://www.ustacoaching.com';
// the source's public IdP client id (window.coaching.idpProperties.clientId)
export const CLIENT_ID = 'JpSsD7mUsRqlEkXw6aQ2MTmamjvd0msr';
const ACCESS_KEY = `access_token_${CLIENT_ID}`;
const REFRESH_KEY = `refresh_token_${CLIENT_ID}`;

let rejected = false; // an API answered 401 during this page view

// the page locale ('/es' for Spanish pages) — same test as scripts.js localePrefix(), kept here
// so this module has no import back to scripts.js
const localePrefix = () => (/(^|\/)es(\/|$)/i.test(window.location.pathname) ? '/es' : '');

function read(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

/**
 * The page that starts the USTA sign-in for the current locale.
 * @returns {string}
 */
export function signInUrl() {
  return `${SOURCE_ORIGIN}${localePrefix() || '/en'}/home/account/dashboard.html`;
}

/**
 * Same check as the source (`coaching.auth.isUserLoggedIn`): access + refresh tokens stored for
 * the client id, and no API has rejected them during this page view.
 * @returns {boolean}
 */
export function isSignedIn() {
  return !rejected && !!read(ACCESS_KEY) && !!read(REFRESH_KEY);
}

/**
 * The visitor's access token ('' when signed out).
 * @param {{ key?: string }} [options] `key`: a form's own "Auth Token Key" (the browser storage
 *   key a site keeps its sign-in under); it wins over the USTA default when set.
 * @returns {string}
 */
export function getToken({ key = '' } = {}) {
  if (rejected) return '';
  if (key) return read(key);
  return isSignedIn() ? read(ACCESS_KEY) : '';
}

/** An API answered 401: treat the visitor as signed out for the rest of this page view. */
export function markSignedOut() {
  rejected = true;
}

/**
 * fetch() with the visitor's token. A 401 marks the visitor signed out; the response is
 * returned either way so callers can tell "signed out" (401) from "failed" (other errors).
 * @param {string} url
 * @param {RequestInit & { tokenKey?: string }} [init]
 * @returns {Promise<Response|null>} null when there is no token (nothing was sent)
 */
export async function fetchSignedIn(url, { tokenKey = '', headers = {}, ...init } = {}) {
  const token = getToken({ key: tokenKey });
  if (!token) return null;
  const resp = await fetch(url, { ...init, headers: { ...headers, Authorization: `Bearer ${token}` } });
  if (resp.status === 401) markSignedOut();
  return resp;
}
