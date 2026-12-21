/*
 * form consent — one row of the `form-consent` tab: a single checkbox to agree to something
 * (terms and conditions, privacy, being contacted). Like AEM's Terms and Conditions.
 *
 * Properties  ID, Name, Label (the sentence by the box; `[text](url)` makes a link, **x** bold),
 *             Description (the terms themselves, shown above the box; same formatting),
 *             Value (sent when ticked; blank = true. Not ticked = false)
 * Constraints Required, Required Message (default: the `consent-required` message), Validator
 * Display     Conditions, Logical Operator, When hidden for visitor
 */
import {
  isTrue, loadComponentCSS, makeCondition, richText, text, uniqueId,
} from '../form-utils.js';
import { msg } from '../messages.js';

export default async function create(row) {
  loadComponentCSS('form-consent');
  const name = text(row.Name);
  const id = text(row.ID) ? `fc-${text(row.ID)}` : uniqueId(name);
  const required = isTrue(row.Required);
  const value = text(row.Value);

  const el = document.createElement('div');
  el.className = 'fc-item fc-consent';
  const describedBy = [];
  if (text(row.Description)) {
    const terms = document.createElement('div');
    terms.className = 'fc-consent-terms';
    terms.id = `${id}-terms`;
    terms.append(richText(row.Description));
    el.append(terms);
    describedBy.push(terms.id);
  }
  const box = document.createElement('div');
  box.className = 'fc-consent-box';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.id = id;
  input.name = name;
  if (required) input.required = true;
  const label = document.createElement('label');
  label.className = 'fc-consent-label';
  label.htmlFor = id;
  // the label's sentence, with its links (richText gives one paragraph per block)
  [...richText(text(row.Label) || name).childNodes].forEach((p) => label.append(...p.childNodes));
  if (required) {
    const star = document.createElement('span');
    star.className = 'fc-required';
    star.setAttribute('aria-hidden', 'true');
    star.textContent = ' *';
    label.append(star);
  }
  box.append(input, label);
  const error = document.createElement('p');
  error.className = 'fc-error';
  error.id = `${id}-error`;
  error.setAttribute('aria-live', 'polite');
  describedBy.push(error.id);
  input.setAttribute('aria-describedby', describedBy.join(' '));
  input.setAttribute('aria-errormessage', error.id);
  el.append(box, error);

  return {
    kind: 'form-consent',
    id: text(row.ID),
    name,
    row,
    el,
    controls: [input],
    readonly: false,
    lockIfFilled: false,
    visibleWhen: makeCondition(row.Conditions, row['Logical Operator']),
    getValue() {
      if (!input.checked) return false;
      return value || true;
    },
    setValue(v) {
      input.checked = v === true || (v !== null && v !== undefined && v !== false
        && String(v) === (value || 'true'));
    },
    setReadonly(readonly) {
      this.readonly = readonly;
      input.disabled = readonly || el.hidden;
      input.setAttribute('aria-readonly', String(readonly));
      el.classList.toggle('is-readonly', readonly);
    },
    message() {
      if (this.readonly || el.hidden || !required || input.checked) return '';
      return text(row['Required Message']) || msg('consent-required');
    },
    validate() {
      const problem = this.message();
      input.setCustomValidity(problem);
      error.textContent = problem;
      return !problem;
    },
  };
}
