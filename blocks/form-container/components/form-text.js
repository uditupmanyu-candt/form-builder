/*
 * form text — one row of the `form-text` tab (the AEM "Form Text Field" dialog).
 *
 * Properties   ID, Constraint (text | email | tel | phone | number | zipCodeUS | url | password),
 *              Label, Name, Hide Label, Transform Input (uppercase | lowercase | capitalize),
 *              Trim input
 * About        Help Message (info icon), Input Placeholder, Description, Autocomplete
 * Constraints  Constraint Message, Make read only, Lock if API not empty, Required,
 *              Required Message, Min chars, Max chars, Min chars message, Max chars message,
 *              Min Value, Max Value (number constraint)
 * Display      Conditions, Logical Operator (show the field only when they match)
 */
import {
  fieldFrame, isTrue, loadComponentCSS, makeCondition, text, uniqueId,
} from '../form-utils.js';

const CONSTRAINTS = {
  email: { type: 'email', re: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, message: 'Please enter a valid email address' },
  tel: { type: 'tel', re: /^\+?[\d\s().-]{10,}$/, message: 'Please enter a valid phone number' },
  phone: { type: 'tel', re: /^\+?[\d\s().-]{10,}$/, message: 'Please enter a valid phone number' },
  zipcodeus: { type: 'text', re: /^\d{5}(-\d{4})?$/, message: 'Please enter a valid ZIP code' },
  number: { type: 'number', re: /^-?\d+(\.\d+)?$/, message: 'Please enter a number' },
  url: { type: 'url', re: /^https?:\/\/\S+$/i, message: 'Please enter a valid URL (https://…)' },
  password: { type: 'password' },
  text: { type: 'text' },
};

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

  const input = document.createElement('input');
  input.type = constraint.type;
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
      if (!v.trim()) return required ? (text(row['Required Message']) || 'This field is required') : '';
      if (constraint.re && !constraint.re.test(v.trim())) {
        return text(row['Constraint Message']) || constraint.message;
      }
      const min = Number(text(row['Min chars']) || 0);
      const max = Number(text(row['Max chars']) || 0);
      if (min && v.length < min) return text(row['Min chars message']) || `Please enter at least ${min} characters`;
      if (max && v.length > max) return text(row['Max chars message']) || `Please enter no more than ${max} characters`;
      if (constraint.type === 'number') {
        const n = Number(v);
        if (text(row['Min Value']) && n < Number(row['Min Value'])) return text(row['Constraint Message']) || `Please enter ${row['Min Value']} or more`;
        if (text(row['Max Value']) && n > Number(row['Max Value'])) return text(row['Constraint Message']) || `Please enter ${row['Max Value']} or less`;
      }
      return '';
    },
    validate() {
      const msg = this.message();
      input.setCustomValidity(msg);
      frame.error.textContent = msg;
      return !msg;
    },
  };
  input.addEventListener('blur', () => component.applyTransform());
  if (isTrue(row['Make read only'])) component.setReadonly(true);
  return component;
}
