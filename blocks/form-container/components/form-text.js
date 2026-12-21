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
  fieldFrame, isTrue, loadComponentCSS, makeCondition, text, uniqueId,
} from '../form-utils.js';
import { compilePattern, constraintOf, textProblem } from '../checks.js';
import { siteSettings } from '../site-config.js';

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
  const constraint = constraintOf(row);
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
      // the shared checks (checks.js): the submit service applies the same ones
      return textProblem(input.value, row, {
        required, pattern, defaultCountry: siteSettings()['default-country'],
      });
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
