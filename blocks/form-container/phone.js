/*
 * form-container phone rules — the `phone` constraint of a text field, per country.
 *
 * The field's `Country` column picks the rule; blank = the site's `default-country` setting
 * (settings tab of /configs/form-builder); blank = US. Spaces, dashes, dots and brackets are
 * ignored, then:
 *   US, CA   +1: 10 digits, the area code doesn't start with 0 or 1; an optional leading 1 / +1
 *   GB (UK)  +44: 10 digits after the trunk 0 or +44 / 0044 (e.g. 07700 900123, +44 7700 900123)
 *   IN       +91: 10 digits starting 6-9 (mobile); an optional leading 0 / 91 / +91 / 0091
 *   other    any other country code, or INTL: international format, + then 7-15 digits (E.164)
 * The value is kept as the visitor typed it. (The `tel` constraint is "any format" and doesn't
 * use these rules.)
 */

export const PHONE_RULES = Object.freeze({
  US: /^(?:\+?1)?[2-9]\d{9}$/,
  CA: /^(?:\+?1)?[2-9]\d{9}$/,
  GB: /^(?:\+44|0044|0)[1-9]\d{9}$/,
  IN: /^(?:\+91|0091|91|0)?[6-9]\d{9}$/,
  INTL: /^\+[1-9]\d{6,14}$/,
});

const ALIASES = { UK: 'GB', INTERNATIONAL: 'INTL', ANY: 'INTL' };

/** The rule's country code for a Country cell (blank = fallback, unknown = INTL). */
export function phoneCountry(cell, fallback = '') {
  const raw = String(cell || fallback || 'US').trim().toUpperCase();
  const code = ALIASES[raw] || raw;
  return PHONE_RULES[code] ? code : 'INTL';
}

/** Is `value` a valid phone number for `country` (a code from phoneCountry)? */
export function isValidPhone(value, country) {
  const digits = String(value ?? '').trim().replace(/[\s().-]/g, '');
  return (PHONE_RULES[country] || PHONE_RULES.INTL).test(digits);
}
