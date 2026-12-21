/*
 * form-container messages — every text the block shows on its own (not authored on a field), in
 * one place, so a site can reword or translate them.
 *
 * Defaults live in DEFAULT_MESSAGES below. A site overrides any of them in its Form Builder
 * settings sheet (/configs/form-builder, tab `messages`, columns `key` | `value`); blank values and
 * unknown keys are ignored. A message authored on the field itself (Required Message, Constraint
 * Message, Pattern Message …) still wins over both.
 *
 * Placeholders in braces are filled in: {min}, {max}, {label}, {title}, {name}, {step}, {n},
 * {total}. A placeholder the caller doesn't pass is left out. Pure strings: never HTML.
 */

export const DEFAULT_MESSAGES = Object.freeze({
  /* field checks */
  required: 'This field is required',
  'select-required': 'Please select an option',
  'date-required': 'Please enter a date',
  'date-incomplete': 'Please choose a month, day and year',
  'date-future': 'The date can\'t be in the future',
  'age-range': 'Age must be between {min} and {max}',
  'age-any': 'any',
  email: 'Please enter a valid email address',
  phone: 'Please enter a valid phone number',
  tel: 'Please enter a valid phone number',
  number: 'Please enter a number',
  zip: 'Please enter a valid ZIP code',
  url: 'Please enter a valid URL (https://…)',
  name: 'Please use letters, spaces, hyphens and apostrophes only',
  pattern: 'Please match the requested format',
  'min-chars': 'Please enter at least {min} characters',
  'max-chars': 'Please enter no more than {max} characters',
  'min-value': 'Please enter {min} or more',
  'max-value': 'Please enter {max} or less',

  /* option lists (options.js) and type-ahead lookups (form-lookup) */
  'options-failed': 'We couldn\'t load the choices. Please try again later.',
  'options-failed-fallback': 'We couldn\'t load the latest choices, so a standard list is shown.',
  checking: 'Checking…',
  'lookup-min': 'Type at least {min} characters to search',
  'lookup-searching': 'Searching…',
  'lookup-results': '{n} results. Use the up and down arrows to choose one.',
  'lookup-result': '1 result. Use the up and down arrows to choose it.',
  'lookup-none': 'No results',
  'lookup-failed': 'We couldn\'t search just now. Please try again.',
  'lookup-must-pick': 'Please choose one of the results',

  /* robot check (captcha.js) */
  'captcha-label': 'Robot check',
  'captcha-required': 'Please complete the check that you\'re not a robot.',
  'captcha-failed': 'The robot check couldn\'t load. Please reload the page and try again.',
  'captcha-preview': 'A robot check ({provider}) appears here on the site.',

  /* new field types (Phase C) */
  'consent-required': 'Please tick the box to continue',
  'file-required': 'Please choose a file',
  'file-too-big': '{name} is larger than {max} MB',
  'file-type': '{name} isn\'t an accepted file type ({accept})',
  'file-too-many': 'Please choose no more than {max} files',
  locked: '(locked)',

  /* field parts */
  'date-months': 'January, February, March, April, May, June, July, August, September, October, November, December',
  'date-month': 'Month',
  'date-day': 'Day',
  'date-year': 'Year',
  'more-info': 'More information about {label}',
  'show-options': 'Show options for {label}',

  /* wizard */
  'wizard-step': 'Step',
  'wizard-back': 'Back',
  'wizard-next': 'Next',
  'wizard-counter': '{step} {n} of {total}',
  'wizard-counter-short': '{step} {n} / {total}',

  /* saving */
  'button-submit': 'Submit',
  saved: 'Saved',
  sent: 'Sent',
  'save-failed': 'Something went wrong. Please try again.',
  'sign-in-save': 'Sign in to save your changes.',
  'sign-in-send': 'Sign in to send this.',
  'sign-in-view': 'Sign in to view and update your details.',
  'sign-in': 'Sign in',
  'load-failed': 'We couldn\'t load your details just now, so some parts of this form may be missing. Please try again later.',
  /* Also send to (the submit service) */
  'service-invalid': 'Some answers need attention. Please check them and send again.',
  'service-too-large': 'The files are too large to send together (at most {max} MB in all).',
  'service-partial': 'Your answers were received, but not everything could be sent just now. Your reference: {id}.',
  'service-missing': 'This form can\'t send yet: it has no submit service set up.',
  'service-preview': ' (the email, sheet row and webhook are only sent from the site)',

  /* preview hosts and the Form Builder preview only */
  'preview-sample': 'Preview — sample data. ',
  'previewing-as': 'Previewing as: {name}. Nothing is sent.',
  'what-was-sent': 'What was sent (sample API)',
  'preview-not-sent': 'Preview only: not sent (previewing as {name}).',
  'sample-kept': ' (sample API: kept in this browser)',
  'button-no-api': 'This button has no API to send to yet.',

  /* pop-up */
  'popup-title': 'Form',
  'popup-close': 'Close {title}',
  'popup-preview': 'Opens as a pop-up{from}. Shown here in place.',
  'popup-from': ' (from {how})',
  'popup-from-button': 'the "{label}" button',
  'popup-from-link': 'links to #{link}',
  'popup-from-load': 'opening the page',
});

let overrides = {};

/** Use a site's `messages` tab rows ({ key, value }); called once by loadSiteConfig(). */
export function setMessages(rows) {
  const next = {};
  (Array.isArray(rows) ? rows : []).forEach((r) => {
    const key = String(r?.key ?? r?.Key ?? '').trim();
    const value = String(r?.value ?? r?.Value ?? '');
    if (key && value.trim() && Object.hasOwn(DEFAULT_MESSAGES, key)) next[key] = value;
  });
  overrides = next;
}

/** A message by key, with its {placeholders} filled in. Unknown key = the key itself. */
export function msg(key, vars = {}) {
  const template = overrides[key] ?? DEFAULT_MESSAGES[key] ?? key;
  return template.replace(/\{([a-z]+)\}/gi, (_, name) => (
    vars[name] === undefined || vars[name] === null ? '' : String(vars[name])));
}

/** The site's overrides in force (for the Form Builder and tests). */
export const messageOverrides = () => ({ ...overrides });
