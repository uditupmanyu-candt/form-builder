/*
 * form-container brand checks — a field's `Validator` cell names a function of the brand's (or
 * theme's) JS `validators` (brands/brands.js). It runs after the field's own checks:
 *
 *   validators: {
 *     'usta-number': (value) => (/^\d{10}$/.test(value) ? '' : 'Enter your 10-digit number'),
 *     'email-free': async (value) => { … await fetch(…) …; return taken ? 'Already used' : ''; },
 *     'same-email': (value, ctx) => (value === ctx.values.email ? '' : 'The emails don't match'),
 *   }
 *
 * value  the field's answer; ctx: { brand, theme, visitor, persona, field (the field's data
 *        name), values (the form's current answers, dots nested) }. Return '' when fine, else
 *        the message to show. A check that throws is logged and counts as fine.
 * A check may return a Promise (asynchronous: e.g. ask a server). Then it runs once the visitor
 * stops typing (DEBOUNCE_MS), at once when they leave the field, and is awaited on Save, on a
 * button's own action and on a wizard's Next. While it runs the field shows the `checking`
 * message and its controls are aria-busy; an answer for a value that has since changed is
 * ignored. Synchronous checks run as they always did (every time the field is checked).
 */
import { isEmptyValue } from './form-utils.js';
import { msg } from './messages.js';

export const DEBOUNCE_MS = 400;

/**
 * Add a brand check to a field component (wraps its message(); adds validateAsync()).
 * @param {object} component  a form-container component
 * @param {Function} check    the brand's validator
 * @param {object} o
 * @param {Function} o.context  () → the ctx object for the check (current values included)
 * @param {Function} o.warn     (error) → log a failed check
 */
export function attachBrandCheck(component, check, { context, warn }) {
  const own = component.message.bind(component);
  const state = {
    isAsync: false, key: null, result: '', pending: null, timer: 0, seq: 0,
  };
  // "Checking…": a quiet status under the field while an asynchronous check runs
  const status = document.createElement('p');
  status.className = 'fc-checking';
  status.hidden = true;
  status.setAttribute('aria-live', 'polite');
  component.el.append(status);

  const keyOf = (ctx) => JSON.stringify([component.getValue() ?? null, ctx.values ?? null]);
  const busy = (on) => {
    component.el.classList.toggle('is-pending', on);
    status.hidden = !on;
    status.textContent = on ? msg('checking') : '';
    component.controls.forEach((c) => {
      if (on) c.setAttribute('aria-busy', 'true');
      else c.removeAttribute('aria-busy');
    });
  };
  /** Follow one asynchronous answer; only the latest one counts. */
  const follow = (promise, key) => {
    state.seq += 1;
    const { seq } = state;
    state.key = key;
    busy(true);
    state.pending = Promise.resolve(promise)
      .then((r) => String(r || ''), (e) => { warn(e); return ''; })
      .then((result) => {
        if (seq !== state.seq) return state.pending; // superseded by a newer value
        state.result = result;
        state.pending = null;
        busy(false);
        component.validate();
        return result;
      });
    return state.pending;
  };
  const start = (ctx) => {
    let out;
    try {
      out = check(component.getValue(), ctx);
    } catch (e) {
      warn(e);
      out = '';
    }
    return follow(out, keyOf(ctx));
  };

  component.message = function message() {
    const problem = own();
    if (problem || this.readonly || this.el.hidden) return problem;
    const ctx = context();
    if (!state.isAsync) {
      let out;
      try {
        out = check(this.getValue(), ctx);
      } catch (e) {
        warn(e);
        return '';
      }
      if (!out || typeof out.then !== 'function') return String(out || ''); // as always
      state.isAsync = true;
      follow(out, keyOf(ctx));
      return '';
    }
    if (isEmptyValue(this.getValue())) return '';
    const key = keyOf(ctx);
    if (key === state.key) return state.pending ? '' : state.result;
    // a new value: check it once the visitor pauses
    clearTimeout(state.timer);
    state.timer = setTimeout(() => start(context()), DEBOUNCE_MS);
    return '';
  };

  /** Run the check now (no pause) unless its answer for this value is known; then validate. */
  component.validateAsync = async function validateAsync() {
    const checkable = !this.readonly && !this.el.hidden && !own() && !isEmptyValue(this.getValue());
    if (state.isAsync && checkable) {
      clearTimeout(state.timer);
      const ctx = context();
      if (keyOf(ctx) !== state.key) await start(ctx);
      else if (state.pending) await state.pending;
    }
    return this.validate();
  };
  return component;
}
