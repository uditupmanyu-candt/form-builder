/*
 * form-container brands and themes — the code side of a form's look.
 *
 * A BRAND is a company or site (USTA, …); a THEME is one style of that brand (usta-normal,
 * usta-wizard, …). A form picks both in its sheet: the `Brand` and `Theme` cells of its form row
 * (Form Builder: the Brand / Theme pickers above the preview). A form with no brand, or a brand
 * this code doesn't have, gets the DEFAULT brand. Only brands listed in BRANDS are ever loaded,
 * and only from this folder: a sheet names a brand and a theme, never a URL.
 *
 * One folder per brand, laid out like a brand repo of its own (so a brand can later move to a
 * repo of its own unchanged):
 *   brands/<brand>/brand.json   { id, label, description, css?, js?, themes: [
 *                                   { id, label, description, css?, js? }, … ] }
 *                               file paths are relative to the brand folder. The first theme is
 *                               the brand's default.
 *   brands/<brand>/brand.css    shared by every theme: sets --fc-* tokens (form-container.css) on
 *                               `.form-container.fc-brand-<brand>`
 *   brands/<brand>/brand.js     optional shared hooks
 *   brands/<brand>/themes/<theme>/<theme>.css|.js   the theme's own look / hooks, on
 *                               `.form-container.fc-theme-<theme>`; loaded after the brand's files
 *
 * A .js file's default export = hooks, all optional (a theme's hook wins over the brand's;
 * validators are merged):
 *   onRender(form, ctx)            after a form is drawn and pre-filled
 *   validators: { name(value, ctx) → '' | message }   used by a field's `Validator` cell
 *   beforeSubmit(payload, ctx) → payload               may return a changed payload
 *   afterSubmit(result, ctx)       result = { ok, status, json }
 *   onStep(step, ctx)              a wizard step was shown ({ index, count, el })
 *   visitorFromProfile(profile)    this brand's own profile → visitor values mapping
 * ctx = { brand, theme, visitor (read-only visitor.* values), persona (true while previewing) }.
 * A hook that throws is logged and skipped: the form keeps working.
 */
export const BRAND_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The look of a form with no brand (or one this code doesn't have). */
export const DEFAULT_BRAND = 'default';

/** The brands in this repo (one folder each). */
export const BRANDS = {
  default: { label: 'Default' },
  usta: { label: 'USTA' },
};

/** Older `Brand` values and the brand + theme they became. */
export const ALIASES = {
  'usta-wizard': { brand: 'usta', theme: 'usta-wizard' },
  'net-generation': { brand: 'default', theme: 'default' },
};

const text = (v) => String(v ?? '').trim();
const codeBase = () => (typeof window === 'undefined' ? '' : window.hlx?.codeBasePath || '');
const folder = (brand) => `${codeBase()}/blocks/form-container/brands/${brand}`;
// a file named in brand.json: a plain relative path inside the brand folder, nothing else
const safeFile = (f, ext) => typeof f === 'string' && !f.includes('..')
  && new RegExp(`^[a-z0-9][a-z0-9/_-]*\\.${ext}$`, 'i').test(f);

/**
 * The brand and theme a form asks for (its `Brand` / `Theme` cells).
 * @returns {{ brand: string, theme: string, asked: string, unknown: boolean }}
 *   brand: a brand of this code (DEFAULT_BRAND when blank or unknown); theme: '' = the brand's
 *   first; asked / unknown: what the sheet said, and whether this code has no such brand.
 */
export function resolveBrand(brandCell, themeCell) {
  let brand = text(brandCell).toLowerCase();
  let theme = text(themeCell).toLowerCase();
  const asked = brand;
  if (Object.hasOwn(ALIASES, brand)) {
    theme = theme || ALIASES[brand].theme;
    brand = ALIASES[brand].brand;
  }
  const known = BRAND_ID.test(brand) && Object.hasOwn(BRANDS, brand);
  return {
    brand: known ? brand : DEFAULT_BRAND,
    theme: known && BRAND_ID.test(theme) ? theme : '',
    asked,
    unknown: !!asked && !known,
  };
}

function checkManifest(m, brand) {
  if (!m || typeof m !== 'object') return null;
  const themes = (Array.isArray(m.themes) ? m.themes : [])
    .filter((t) => t && BRAND_ID.test(text(t.id)))
    .map((t) => ({
      id: text(t.id),
      label: text(t.label) || text(t.id),
      description: text(t.description),
      css: safeFile(t.css, 'css') ? t.css : '',
      js: safeFile(t.js, 'js') ? t.js : '',
    }));
  return {
    id: brand,
    label: text(m.label) || BRANDS[brand].label,
    description: text(m.description),
    css: safeFile(m.css, 'css') ? m.css : '',
    js: safeFile(m.js, 'js') ? m.js : '',
    themes: themes.length ? themes : [{
      id: brand, label: BRANDS[brand].label, description: '', css: '', js: '',
    }],
  };
}

const manifests = new Map();
/** A brand's brand.json (checked), once per page; null when it isn't a brand of this code. */
export function loadManifest(brand) {
  if (!BRAND_ID.test(brand || '') || !Object.hasOwn(BRANDS, brand)) return Promise.resolve(null);
  if (!manifests.has(brand)) {
    manifests.set(brand, fetch(`${folder(brand)}/brand.json`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((m) => checkManifest(m || {}, brand)));
  }
  return manifests.get(brand);
}

/**
 * The files to load for a theme of a brand: the brand's own first, then the theme's.
 * An unknown or blank theme = the brand's first theme.
 * @returns {{ theme: string, css: string[], js: string[] }}
 */
export function brandAssets(manifest, themeId) {
  const theme = manifest.themes.find((t) => t.id === themeId) || manifest.themes[0];
  const at = (f) => `${folder(manifest.id)}/${f}`;
  return {
    theme: theme.id,
    css: [manifest.css, theme.css].filter(Boolean).map(at),
    js: [manifest.js, theme.js].filter(Boolean).map(at),
  };
}

/** Hooks from several files (brand first, then theme): later wins; validators are merged. */
export function mergeHooks(list) {
  return list.reduce((all, h) => ({
    ...all,
    ...h,
    validators: { ...(all.validators || {}), ...(h?.validators || {}) },
  }), {});
}
