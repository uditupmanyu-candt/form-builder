/*
 * form-container brands — the code side of a brand. A form picks its brand in its sheet (the
 * `Brand` cell of the form row); the site's settings sheet (/configs/form-builder.json, brands
 * tab) decides which brands authors can pick. Only brands listed HERE are ever loaded, and only
 * from this folder: a sheet can name a brand, never a URL.
 *
 *   brands/<id>/<id>.css   required. Sets the --fc-* tokens (form-container.css) on
 *                          `.form-container.fc-brand-<id>`, plus anything genuinely brand-only.
 *   brands/<id>/<id>.js    optional (script: true). Default export = hooks, all optional:
 *     onRender(form, ctx)            after a form is drawn and pre-filled
 *     validators: { name(value, ctx) → '' | message }   used by a field's `Validator` cell
 *     beforeSubmit(payload, ctx) → payload               may return a changed payload
 *     afterSubmit(result, ctx)       result = { ok, status, json }
 *     onStep(step, ctx)              a wizard step was shown ({ index, count, el })
 *     visitorFromProfile(profile)    this brand's own profile → visitor values mapping
 *   ctx = { brand, visitor (read-only visitor.* values), persona (true while previewing) }.
 *   A hook that throws is logged and skipped: the form keeps working.
 */
export const BRAND_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const BRANDS = {
  usta: { label: 'USTA', script: false },
  'net-generation': { label: 'Net Generation', script: true },
  // the ustacoaching.com multi-step pop-up (Join, quiz, onboarding): white card, lime answers
  'usta-wizard': { label: 'USTA Coaching wizard', script: false },
};

const codeBase = () => window.hlx?.codeBasePath || '';

/** The brand's files, or null when the id isn't a known brand. */
export function brandFiles(id) {
  if (!BRAND_ID.test(id || '') || !Object.hasOwn(BRANDS, id)) return null;
  const base = `${codeBase()}/blocks/form-container/brands/${id}/${id}`;
  return { css: `${base}.css`, js: BRANDS[id].script ? `${base}.js` : '' };
}
