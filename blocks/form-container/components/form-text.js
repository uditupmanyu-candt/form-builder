/*
 * form text — one row of the `form-text` tab (the AEM "Form Text Field" dialog).
 *
 * Properties   ID, Constraint (text | textarea | name | email | tel | phone | number | zipCodeUS |
 *              url | password), Rows (textarea: visible lines, default 4), Label, Name,
 *              Hide Label, Transform Input (uppercase | lowercase | capitalize), Trim input,
 *              Country (phone: US | CA | GB | IN | INTL; blank = the
 *              site's default-country, blank = US)
 * About        Help Message (info icon), Input Placeholder, Description, Autocomplete
 * Constraints  Constraint Message, Make read only, Lock if API not empty, Required,
 *              Required Message, Pattern (a regular expression the whole value must match),
 *              Pattern Message, Min chars, Max chars, Min chars message, Max chars message,
 *              Min Value, Max Value, Min Value Message, Max Value Message (number constraint)
 * Display      Conditions, Logical Operator (show the field only when they match)
 *
 * Checks, in order (the first that fails is shown): Required → the Constraint's format → Pattern
 * → Min / Max chars → Min / Max Value. A message authored on the field wins; else the site's
 * `messages` tab; else the default (messages.js).
 *   name   letters (any language), spaces, hyphens and apostrophes, with at least one letter
 *   phone  per country (phone.js): e.g. US 10 digits, optional +1. Before 2026-12 `phone` was the
 *          same loose check as `tel`; existing `phone` fields now use their country's rule
 *   tel    any format: + and 10 or more digits, spaces, ( ) . - (unchanged)
 */
import {
  compilePattern, fieldFrame, isTrue, loadComponentCSS, makeCondition, text, uniqueId,
} from '../form-utils.js';
import { msg } from '../messages.js';
import { isValidPhone, phoneCountry } from '../phone.js';
import { siteSettings } from '../site-config.js';

// `test(value, row)` replaces `re` where the check needs more than one regex
const CONSTRAINTS = {
  name: { type: 'text', re: /^(?=.*\p{L})[\p{L}\p{M} '’-]+$/u, message: 'name' },
  email: { type: 'email', re: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, message: 'email' },
  tel: { type: 'tel', re: /^\+?[\d\s().-]{10,}$/, message: 'tel' },
  phone: {
    type: 'tel',
    test: (v, row) => isValidPhone(v, phoneCountry(row.Country, siteSettings()['default-country'])),
    message: 'phone',
  },
  zipcodeus: { type: 'text', re: /^\d{5}(-\d{4})?$/, message: 'zip' },
  number: { type: 'number', re: /^-?\d+(\.\d+)?$/, message: 'number' },
  url: { type: 'url', re: /^https?:\/\/\S+$/i, message: 'url' },
  password: { type: 'password' },
  text: { type: 'text' },
  // long text: a <textarea>, with every check a text field has
  textarea: { type: 'textarea' },
};
// a Pattern is only tried on values up to this length (longer = fails), so an author's
// expression can't hang the page on a pasted wall of text
const PATTERN_MAX_LENGTH = 1000;

function formatOk(constraint, value, row) {
  if (constraint.test) return constraint.test(value, row);
  return !constraint.re || constraint.re.test(value);
}

function transform(value, row) {
  let v = value;
  if (isTrue(row['Trim input'])) v = v.trim();
  switch (text(row['Transform Input']).toLowerCase()) {
    case 'uppercase': return v.toUpperCase();
    case 'lowercase': return v.toLowerCase();
    case 'capitalize': return v.replace(/\b\p{L}/gu, (c) => c.toUpperCase());
    default: return v;
  }
}

export default async function create(row) {
  loadComponentCSS('form-text');
  const name = text(row.Name);
  const key = text(row.Constraint).replace(/[\s_-]+/g, '').toLowerCase() || 'text';
  const constraint = CONSTRAINTS[key] || CONSTRAINTS.text;
  const id = text(row.ID) ? `fc-${text(row.ID)}` : uniqueId(name);
  const required = isTrue(row.Required) && !isTrue(row['Make read only']);
  // an expression that can't be read is ignored (Form Builder flags it), never a crash
  const pattern = compilePattern(row.Pattern, (problem) => {
    // eslint-disable-next-line no-console
    console.warn(`form-container: field "${text(row.ID) || name}": Pattern ignored (${problem})`);
  });

  const el = document.createElement('div');
  el.className = 'fc-item fc-text';
  const frame = fieldFrame({
    id,
    label: text(row.Label) || name,
    required,
    helpMessage: text(row['Help Message']),
    description: text(row.Description),
    hideLabel: isTrue(row['Hide Label']),
  });

  const multiline = constraint.type === 'textarea';
  const input = document.createElement(multiline ? 'textarea' : 'input');
  if (multiline) input.rows = Math.min(Math.max(Number.parseInt(text(row.Rows), 10) || 4, 2), 20);
  else input.type = constraint.type;
  input.id = id;
  input.name = name;
  if (constraint.type === 'tel') input.inputMode = 'tel';
  if (text(row['Input Placeholder'])) input.placeholder = text(row['Input Placeholder']);
  if (text(row.Autocomplete)) input.autocomplete = text(row.Autocomplete);
  if (required) input.required = true;
  if (constraint.type === 'number') {
    if (text(row['Min Value'])) input.min = text(row['Min Value']);
    if (text(row['Max Value'])) input.max = text(row['Max Value']);
  }
  frame.describe(input);
  el.append(frame.labelRow);
  if (frame.tip) el.append(frame.tip);
  if (frame.desc) el.append(frame.desc);
  el.append(input, frame.error);

  const component = {
    kind: 'form-text',
    id: text(row.ID),
    name,
    row,
    el,
    controls: [input],
    readonly: false,
    lockIfFilled: isTrue(row['Lock if API not empty']),
    visibleWhen: makeCondition(row.Conditions, row['Logical Operator']),
    getValue() {
      return input.value === '' ? null : input.value;
    },
    setValue(value) {
      input.value = value ?? '';
    },
    setReadonly(readonly) {
      this.readonly = readonly;
      input.readOnly = readonly;
      if (readonly) input.required = false; // enabling read-only disables required
      input.setAttribute('aria-readonly', String(readonly));
      el.classList.toggle('is-readonly', readonly);
    },
    applyTransform() {
      if (!input.readOnly) input.value = transform(input.value, row);
    },
    message() {
      if (this.readonly || el.hidden) return '';
      const v = input.value;
      if (!v.trim()) return required ? (text(row['Required Message']) || msg('required')) : '';
      if (!formatOk(constraint, v.trim(), row)) {
        return text(row['Constraint Message']) || msg(constraint.message);
      }
      if (pattern && (v.length > PATTERN_MAX_LENGTH || !pattern.test(v.trim()))) {
        return text(row['Pattern Message']) || msg('pattern');
      }
      const min = Number(text(row['Min chars']) || 0);
      const max = Number(text(row['Max chars']) || 0);
      if (min && v.length < min) return text(row['Min chars message']) || msg('min-chars', { min });
      if (max && v.length > max) return text(row['Max chars message']) || msg('max-chars', { max });
      if (constraint.type === 'number') {
        const n = Number(v);
        const low = text(row['Min Value']);
        const high = text(row['Max Value']);
        // own message, else Constraint Message (how it worked before), else the default
        if (low && n < Number(low)) {
          return text(row['Min Value Message']) || text(row['Constraint Message']) || msg('min-value', { min: low });
        }
        if (high && n > Number(high)) {
          return text(row['Max Value Message']) || text(row['Constraint Message']) || msg('max-value', { max: high });
        }
      }
      return '';
    },
    validate() {
      const problem = this.message();
      input.setCustomValidity(problem);
      frame.error.textContent = problem;
      return !problem;
    },
  };
  input.addEventListener('blur', () => component.applyTransform());
  if (isTrue(row['Make read only'])) component.setReadonly(true);
  return component;
}
