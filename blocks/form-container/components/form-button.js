/*
 * form button — one row of the `form-button` tab (the AEM "Form Button" component).
 *
 * Settings  ID, Title (button text), Name, Type (submit | reset), Submit Title (message shown
 *           after a successful save, e.g. "Updates Saved"), Sticky (stays in view at the
 *           bottom of the screen), Analytics Link
 * Display   Conditions, Logical Operator
 */
import {
  isTrue, loadComponentCSS, makeCondition, text,
} from '../form-utils.js';

export default async function create(row) {
  loadComponentCSS('form-button');
  const el = document.createElement('div');
  el.className = 'fc-item fc-button';
  if (isTrue(row.Sticky)) el.classList.add('is-sticky');

  const button = document.createElement('button');
  button.type = text(row.Type).toLowerCase() === 'reset' ? 'reset' : 'submit';
  button.className = 'fc-button-control';
  button.textContent = text(row.Title) || 'Submit';
  if (text(row.Name)) button.name = text(row.Name);
  if (text(row['Analytics Link'])) button.dataset.analyticsLink = text(row['Analytics Link']);

  const status = document.createElement('p');
  status.className = 'fc-status';
  status.setAttribute('role', 'status');
  el.append(button, status);

  return {
    kind: 'form-button',
    id: text(row.ID),
    name: '',
    row,
    el,
    controls: [],
    button,
    successTitle: text(row['Submit Title']),
    visibleWhen: makeCondition(row.Conditions, row['Logical Operator']),
    setStatus(message, isError = false) {
      status.textContent = message || '';
      el.classList.toggle('has-error', !!isError);
    },
  };
}
