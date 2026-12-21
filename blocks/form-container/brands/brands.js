/*
 * form-container brands and themes — where a form's look comes from.
 *
 * A BRAND is a company or site (USTA, …); a THEME is one style of that brand (usta-normal,
 * usta-wizard, …). A form picks both in its sheet: the `Brand` and `Theme` cells of its form row
 * (Form Builder: the Brand / Theme pickers above the preview).
 *
 * Brands and themes are NOT in this code: they are defined once for the whole organisation in the
 * ORG SHEET, /configs/form-builder-org in the content of the Form Builder app's own site
 * (form-builder, ORG_SETTINGS), edited in Document Authoring like any sheet:
 *   brands    ID | Label | Description | Repo | Ref | CSS | JS | Old IDs
 *             Repo = the brand's code repo in this organisation (`<org>/<repo>`), Ref = its branch
 *             (blank = main); CSS / JS = files shared by every theme, paths from the repo root;
 *             Old IDs = older Brand values that mean this brand (e.g. net-generation)
 *   themes    Brand | ID | Label | Description | CSS | JS | Old IDs
 *             one row per theme; the first theme of a brand is its default; CSS / JS = the
 *             theme's own files (loaded after the brand's); Old IDs = older Brand values that mean
 *             this brand AND theme (e.g. usta-wizard)
 *   settings  key | value     default-brand = the brand of a form with none (or an unknown one)
 * Each site's own Form Builder sheet (/configs/form-builder, brands tab) only chooses which of the
 * org's brands its authors can pick (Form Builder; blank tab = all).
 *
 * What stays in code, on purpose: where the org sheet is, and that files are only ever loaded
 * from repos of this organisation (ORG), served by Edge Delivery. A sheet row pointing anywhere
 * else is ignored. A brand's JS runs on every page that uses it: keep editing the org sheet and
 * pushing to brand repos to trusted people.
 *
 * CSS sets --fc-* tokens (form-container.css) on `.form-container.fc-brand-<brand>` (brand file)
 * and `.form-container.fc-theme-<theme>` (theme file). A .js file's default export = hooks, all
 * optional (a theme's hook wins over the brand's; validators are merged):
 *   onRender(form, ctx) · validators: { name(value, ctx) → '' | message, or a Promise of one:
 *   see validators.js; ctx also has field and values } · beforeSubmit(payload,
 *   ctx) → payload · afterSubmit(result, ctx) · onStep(step, ctx) · visitorFromProfile(profile)
 * ctx = { brand, theme, visitor (read-only visitor.* values), persona (true while previewing) }.
 * A hook that throws is logged and skipped: the form keeps working. When the org sheet can't be
 * read, forms show the block's own look (form-container.css) and keep working.
 */
export const BRAND_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** The organisation: brand files are only ever loaded from its repos. */
export const ORG = 'uditupmanyu-candt';

/**
 * Where the org sheet is: the Form Builder app's own site (its preview for preview pages). Other
 * sites' pages read it cross-site, so that site sends Access-Control-Allow-Origin for this path.
 */
export const ORG_SETTINGS = {
  site: 'form-builder', ref: 'main', path: '/configs/form-builder-org.json',
};

/** On localhost (development), the org sheet is read from this copy in the local content. */
export const LOCAL_ORG_SHEET = '/configs/form-builder-org.json';

const text = (v) => String(v ?? '').trim();
const win = () => (typeof window === 'undefined' ? null : window);
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HOST = /^([a-z0-9-]+)--([a-z0-9-]+)--([a-z0-9-]+)\.aem\.(page|live)$/;

/** This page's Edge Delivery host ({ ref, repo, org, tier }); null on localhost / own domain. */
function here() {
  const m = (win()?.location.hostname || '').match(HOST);
  return m ? {
    ref: m[1], repo: m[2], org: m[3], tier: m[4],
  } : null;
}
const tier = () => here()?.tier || 'live'; // preview pages read previews, everything else live
const isLocal = () => /^(localhost|127\.0\.0\.1)$/.test(win()?.location.hostname || '');

export function orgSheetUrl() {
  if (isLocal()) return LOCAL_ORG_SHEET;
  return `https://${ORG_SETTINGS.ref}--${ORG_SETTINGS.site}--${ORG}.aem.${tier()}${ORG_SETTINGS.path}`;
}

// a file named in the sheet: a plain path inside the repo, nothing else
const safeFile = (f, ext) => {
  const v = text(f).replace(/^\//, '');
  return v && !v.includes('..') && new RegExp(`^[a-z0-9][a-z0-9/_.-]*\\.${ext}$`, 'i').test(v) ? v : '';
};

const sheetRows = (json, tab) => (Array.isArray(json?.[tab]?.data) ? json[tab].data : []);
const list = (v) => text(v).toLowerCase().split(/[\s,]+/).filter(Boolean);

/**
 * The org sheet → { brands: Map(id → brand), aliases: Map(old id → { brand, theme }),
 * defaultBrand, warnings }. brand = { id, label, description, repo, ref, css, js, themes: [...] }.
 */
export function parseOrgSheet(json) {
  const warnings = [];
  const brands = new Map();
  const aliases = new Map();
  sheetRows(json, 'brands').forEach((r, i) => {
    const id = text(r.ID).toLowerCase();
    if (!id) return;
    if (!BRAND_ID.test(id)) { warnings.push(`Brand row ${i + 1}: "${r.ID}" is not a valid ID.`); return; }
    if (brands.has(id)) { warnings.push(`Brand "${id}" is listed twice: the first row is used.`); return; }
    const [org, repo, extra] = text(r.Repo).toLowerCase().split('/');
    if (org !== ORG || !NAME.test(repo || '') || extra) {
      warnings.push(`Brand "${id}": Repo must be a repo of ${ORG} ("${ORG}/<repo>").`);
      return;
    }
    const ref = text(r.Ref).toLowerCase() || 'main';
    if (!NAME.test(ref)) { warnings.push(`Brand "${id}": "${r.Ref}" is not a branch name.`); return; }
    brands.set(id, {
      id,
      label: text(r.Label) || id,
      description: text(r.Description),
      repo,
      ref,
      css: safeFile(r.CSS, 'css'),
      js: safeFile(r.JS, 'js'),
      themes: [],
    });
    list(r['Old IDs']).forEach((old) => aliases.set(old, { brand: id, theme: '' }));
  });
  sheetRows(json, 'themes').forEach((r, i) => {
    const brand = brands.get(text(r.Brand).toLowerCase());
    const id = text(r.ID).toLowerCase();
    if (!id && !text(r.Brand)) return;
    if (!brand) { warnings.push(`Theme row ${i + 1}: brand "${r.Brand}" is not in the brands tab.`); return; }
    if (!BRAND_ID.test(id)) { warnings.push(`Theme row ${i + 1}: "${r.ID}" is not a valid ID.`); return; }
    if (brand.themes.some((t) => t.id === id)) return;
    brand.themes.push({
      id,
      label: text(r.Label) || id,
      description: text(r.Description),
      css: safeFile(r.CSS, 'css'),
      js: safeFile(r.JS, 'js'),
    });
    list(r['Old IDs']).forEach((old) => aliases.set(old, { brand: brand.id, theme: id }));
  });
  brands.forEach((b) => {
    if (!b.themes.length) {
      b.themes.push({
        id: b.id, label: b.label, description: '', css: '', js: '',
      });
    }
  });
  const setting = sheetRows(json, 'settings')
    .find((r) => text(r.key ?? r.Key).toLowerCase() === 'default-brand');
  const wanted = text(setting?.value ?? setting?.Value).toLowerCase();
  const defaultBrand = brands.has(wanted) ? wanted : [...brands.keys()][0] || '';
  return {
    brands, aliases, defaultBrand, warnings,
  };
}

let orgPromise;
/** The org sheet (parsed), once per page; an empty set of brands when it can't be read. */
export function loadOrgBrands(fetchImpl = (u) => fetch(u)) {
  if (!orgPromise) {
    orgPromise = fetchImpl(orgSheetUrl())
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((json) => ({ ...parseOrgSheet(json || {}), found: !!json }));
  }
  return orgPromise;
}

/**
 * The brand and theme a form asks for (its `Brand` / `Theme` cells), against the org's brands.
 * @returns {{ brand: string, theme: string, asked: string, unknown: boolean }}
 *   brand: one of the org's brands (its default when blank or unknown; '' when it has none);
 *   theme: '' = the brand's first; unknown: the sheet named a brand the org doesn't have.
 */
export function resolveBrand(org, brandCell, themeCell) {
  let brand = text(brandCell).toLowerCase();
  let theme = text(themeCell).toLowerCase();
  const asked = brand;
  const alias = org.aliases.get(brand);
  if (alias && !org.brands.has(brand)) {
    theme = theme || alias.theme;
    brand = alias.brand;
  }
  const known = org.brands.has(brand);
  return {
    brand: known ? brand : org.defaultBrand,
    theme: known && BRAND_ID.test(theme) ? theme : '',
    asked,
    unknown: !!asked && !known,
  };
}

/** A file of a brand's repo: this site's own code when it's the same repo, else the repo's site. */
export function fileUrl(brand, path) {
  const h = here();
  if ((h && h.org === ORG && h.repo === brand.repo) || (!h && isLocal())) {
    // the same repo (incl. its branch previews) or local development: this code's own copy
    return `${win()?.hlx?.codeBasePath || ''}/${path}`;
  }
  return `https://${brand.ref}--${brand.repo}--${ORG}.aem.${tier()}/${path}`;
}

/**
 * The files to load for a theme of a brand: the brand's own first, then the theme's.
 * An unknown or blank theme = the brand's first theme.
 * @returns {{ theme: string, css: string[], js: string[] }}
 */
export function brandAssets(brand, themeId) {
  const theme = brand.themes.find((t) => t.id === themeId) || brand.themes[0];
  const at = (f) => fileUrl(brand, f);
  return {
    theme: theme.id,
    css: [brand.css, theme.css].filter(Boolean).map(at),
    js: [brand.js, theme.js].filter(Boolean).map(at),
  };
}

/** Hooks from several files (brand first, then theme): later wins; validators are merged. */
export function mergeHooks(hooks) {
  return hooks.reduce((all, h) => ({
    ...all,
    ...h,
    validators: { ...(all.validators || {}), ...(h?.validators || {}) },
  }), {});
}
