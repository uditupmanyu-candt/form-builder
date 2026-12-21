/*
 * form button — one row of the `form-button` tab (the AEM "Form Button" component).
 *
 * Settings  ID, Title (button text), Name, Type (submit | reset), Submit Title (message shown
 *           after a successful save, e.g. "Updates Saved"), Sticky (stays in view at the
 *           bottom of the screen), Analytics Link
 * Display   Conditions, Logical Operator
 * Action    (optional: blank = the form's own save) Action API (the settings sheet's API id,
 *           for the builder), Action Method, Action Endpoint, Action API Base (blank = the form's),
 *           Action Sends (all | section | fields), Action Fields (data names, comma-separated),
 *           Clear After Action. Only the fields it sends are checked and sent.
 */
import {
  isTrue, loadComponentCSS, makeCondition, text,
} from '../form-utils.js';
import { msg } from '../messages.js';

export default async function create(row) {
  loadComponentCSS('form-button');
  const el = document.createElement('div');
  el.className = 'fc-item fc-button';
  if (isTrue(row.Sticky)) el.classList.add('is-sticky');

  const button = document.createElement('button');
  button.type = text(row.Type).toLowerCase() === 'reset' ? 'reset' : 'submit';
  button.className = 'fc-button-control';
  button.textContent = text(row.Title) || msg('button-submit');
  if (text(row.Name)) button.name = text(row.Name);
  if (text(row['Analytics Link'])) button.dataset.analyticsLink = text(row['Analytics Link']);

  // its own action: an endpoint of its own and / or only part of the form's data
  const endpoint = text(row['Action Endpoint']);
  const sends = (text(row['Action Sends']) || 'all').toLowerCase();
  const action = endpoint || sends !== 'all' ? {
    endpoint,
    method: text(row['Action Method']).toUpperCase() || 'POST',
    base: text(row['Action API Base']),
    sends: ['section', 'fields'].includes(sends) ? sends : 'all',
    fields: text(row['Action Fields']).split(/[\s,]+/).filter(Boolean),
    clear: isTrue(row['Clear After Action']),
  } : null;
  // the browser would check every required field of the form: this button checks its own
  if (action && action.sends !== 'all') button.formNoValidate = true;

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
    action,
    visibleWhen: makeCondition(row.Conditions, row['Logical Operator']),
    setStatus(message, isError = false) {
      status.textContent = message || '';
      el.classList.toggle('has-error', !!isError);
      el.querySelector('.fc-sent')?.remove();
    },
    /** Sample API only: show the data a save sent, so authors can see what their settings do. */
    showSent(sent) {
      el.querySelector('.fc-sent')?.remove();
      const box = document.createElement('details');
      box.className = 'fc-sent';
      box.open = true;
      const summary = document.createElement('summary');
      summary.textContent = msg('what-was-sent');
      const pre = document.createElement('pre');
      pre.textContent = JSON.stringify(sent, null, 2);
      box.append(summary, pre);
      el.append(box);
    },
  };
}
