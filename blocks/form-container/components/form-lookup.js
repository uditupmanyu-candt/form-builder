/*
 * form lookup — one row of the `form-lookup` tab: a type-ahead search field (an ARIA 1.2
 * combobox with a list popup) that asks an endpoint as the visitor types.
 *
 * Properties  ID, Label, Name, Input Placeholder, Hide Label, Autocomplete
 * Search      Endpoint (API path after the form's API Base, or an https URL),
 *             Query Param (default q: the typed text is sent as ?q=…), Request Params (more
 *             `name = value` lines, as for option lists: `store:field`, `urlParam:x` …),
 *             Min Chars (default 2), Debounce (ms after the last key, default 300),
 *             Max Results (default 10), Results Path (where the list is; blank = the response,
 *             or its data / items / results), Label Path / Value Path (each result's label and
 *             value; blank = Label / Value, label / value, name / id)
 * Picking     Must Pick From Results (true: only a chosen result counts as an answer),
 *             Fill Map (`result path -> field name` lines: picking a result also fills these
 *             fields, e.g. `address.city -> city`)
 * Constraints Required, Required Message, Make read only, Lock if API not empty, Validator
 * About       Help Message (info icon), Description
 * Display     Conditions, Logical Operator, When hidden for visitor
 *
 * Keyboard: ↓ / ↑ move through the results (↓ also opens them), Enter picks, Escape closes
 * (a second Escape clears the text), Tab leaves. A polite status line says how many results there
 * are. The answer is the picked result's value (or, without Must Pick, the typed text).
 * The sample API (a path API Base) answers from its sheet: results are the rows whose label
 * contains the typed text.
 */
import {
  fieldFrame, getPath, isTrue, loadComponentCSS, makeCondition, parseArrowMap, parseEqualsMap,
  resolveSource, text, uniqueId,
} from '../form-utils.js';
import { msg } from '../messages.js';

const asList = (json) => (Array.isArray(json) ? json
  : (json?.data || json?.items || json?.results || []));

/** One result → { label, value, item }. */
function toResult(item, labelPath, valuePath) {
  if (item === null || typeof item !== 'object') return { label: String(item), value: String(item), item };
  const pick = (path, guesses) => (path ? getPath(item, path) : guesses.map((g) => item[g])
    .find((v) => v !== undefined && v !== null && v !== ''));
  const value = pick(valuePath, ['Value', 'value', 'id', 'ID', 'code']);
  const label = pick(labelPath, ['Label', 'label', 'name', 'Name', 'title']) ?? value;
  return { label: String(label ?? ''), value: String(value ?? label ?? ''), item };
}

export default async function create(row, ctx) {
  loadComponentCSS('form-lookup');
  const name = text(row.Name);
  const id = text(row.ID) ? `fc-${text(row.ID)}` : uniqueId(name);
  const required = isTrue(row.Required) && !isTrue(row['Make read only']);
  const mustPick = isTrue(row['Must Pick From Results']);
  const minChars = Math.max(0, Number.parseInt(text(row['Min Chars']), 10) || 2);
  const debounce = Math.max(0, Number.parseInt(text(row.Debounce), 10) || 300);
  const maxResults = Math.max(1, Number.parseInt(text(row['Max Results']), 10) || 10);
  const queryParam = text(row['Query Param']) || 'q';
  const extra = parseEqualsMap(row['Request Params']);
  const fillMap = parseArrowMap(row['Fill Map']);
  const label = text(row.Label) || name;

  const el = document.createElement('div');
  el.className = 'fc-item fc-lookup';
  const frame = fieldFrame({
    id,
    label,
    required,
    helpMessage: text(row['Help Message']),
    description: text(row.Description),
    hideLabel: isTrue(row['Hide Label']),
  });

  const input = document.createElement('input');
  input.type = 'text';
  input.id = id;
  input.name = name;
  input.autocomplete = text(row.Autocomplete) || 'off';
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  if (text(row['Input Placeholder'])) input.placeholder = text(row['Input Placeholder']);
  if (required) input.required = true;
  const list = document.createElement('ul');
  list.id = `${id}-results`;
  list.className = 'fc-lookup-results';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', label);
  list.hidden = true;
  input.setAttribute('aria-controls', list.id);
  const status = document.createElement('p');
  status.className = 'fc-lookup-status';
  status.id = `${id}-status`;
  status.setAttribute('aria-live', 'polite');
  frame.describe(input);

  const box = document.createElement('div');
  box.className = 'fc-lookup-box';
  box.append(input, list);
  el.append(frame.labelRow);
  if (frame.tip) el.append(frame.tip);
  if (frame.desc) el.append(frame.desc);
  el.append(box, status, frame.error);

  let results = [];
  let active = -1;
  let selected = null; // { label, value, item } once a result is picked
  let timer = 0;
  let seq = 0;

  const close = () => {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  };
  const highlight = (i) => {
    active = i;
    [...list.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === i)));
    if (i >= 0) {
      input.setAttribute('aria-activedescendant', `${id}-result-${i}`);
      list.children[i]?.scrollIntoView?.({ block: 'nearest' });
    } else input.removeAttribute('aria-activedescendant');
  };
  const draw = () => {
    list.textContent = '';
    results.forEach((r, i) => {
      const li = document.createElement('li');
      li.id = `${id}-result-${i}`;
      li.className = 'fc-lookup-option';
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.textContent = r.label;
      // keep the focus in the field: pick on mousedown, not click
      li.addEventListener('mousedown', (e) => {
        e.preventDefault();
        // eslint-disable-next-line no-use-before-define
        pick(i);
      });
      list.append(li);
    });
    const open = results.length > 0;
    list.hidden = !open;
    input.setAttribute('aria-expanded', String(open));
    highlight(-1);
  };

  const component = {
    kind: 'form-lookup',
    id: text(row.ID),
    name,
    row,
    el,
    controls: [input],
    readonly: false,
    lockIfFilled: isTrue(row['Lock if API not empty']),
    visibleWhen: makeCondition(row.Conditions, row['Logical Operator']),
    /** Set by the form: put a value in another field (Fill Map). */
    fillField: null,
    getValue() {
      if (selected && input.value === selected.label) return selected.value;
      if (mustPick) return null;
      return input.value.trim() === '' ? null : input.value.trim();
    },
    setValue(value) {
      const v = value === null || value === undefined ? '' : String(value);
      input.value = v;
      selected = v ? { label: v, value: v, item: null } : null;
      results = [];
      draw();
    },
    setReadonly(readonly) {
      this.readonly = readonly;
      input.readOnly = readonly;
      if (readonly) input.required = false;
      input.setAttribute('aria-readonly', String(readonly));
      el.classList.toggle('is-readonly', readonly);
      if (readonly) close();
    },
    message() {
      if (this.readonly || el.hidden) return '';
      const typed = input.value.trim();
      if (!typed) return required ? (text(row['Required Message']) || msg('required')) : '';
      if (mustPick && !(selected && input.value === selected.label)) return msg('lookup-must-pick');
      return '';
    },
    validate() {
      const problem = this.message();
      input.setCustomValidity(problem);
      frame.error.textContent = problem;
      return !problem;
    },
  };

  function pick(i) {
    const r = results[i];
    if (!r) return;
    selected = r;
    input.value = r.label;
    close();
    status.textContent = '';
    fillMap.forEach(({ from, to }) => {
      component.fillField?.(to, r.item ? getPath(r.item, from) : null);
    });
    input.dispatchEvent(new Event('change', { bubbles: true })); // rules, dirty state, cascades
  }

  async function search(query) {
    seq += 1;
    const mine = seq;
    status.textContent = msg('lookup-searching');
    const values = ctx.values?.() || {};
    const params = [[queryParam, query]];
    extra.forEach(({ key, value }) => {
      const v = resolveSource(value, values);
      if (v !== undefined && v !== null && v !== '') params.push([key, String(v)]);
    });
    let r;
    try {
      r = await ctx.request({
        kind: 'api', url: text(row.Endpoint), method: 'GET', params,
      });
    } catch {
      r = null;
    }
    if (mine !== seq) return; // the visitor typed on: a newer search counts
    if (!r || r.json === null || r.json === undefined) {
      results = [];
      draw();
      status.textContent = msg('lookup-failed');
      return;
    }
    let items = text(row['Results Path']) ? getPath(r.json, text(row['Results Path'])) : asList(r.json);
    if (!Array.isArray(items)) items = [];
    let found = items.map((it) => toResult(it, text(row['Label Path']), text(row['Value Path'])));
    if (r.filter) { // the sample API: its sheet holds every row, so filter here
      const q = query.toLowerCase();
      found = found.filter((f) => f.label.toLowerCase().includes(q));
    }
    results = found.filter((f) => f.value !== '').slice(0, maxResults);
    draw();
    if (!results.length) status.textContent = msg('lookup-none');
    else status.textContent = results.length === 1 ? msg('lookup-result') : msg('lookup-results', { n: results.length });
  }

  input.addEventListener('input', () => {
    if (component.readonly) return;
    if (selected && input.value !== selected.label) selected = null;
    clearTimeout(timer);
    const query = input.value.trim();
    if (query.length < minChars) {
      seq += 1; // forget a search in flight
      results = [];
      draw();
      status.textContent = query ? msg('lookup-min', { min: minChars }) : '';
      return;
    }
    timer = setTimeout(() => search(query), debounce);
  });
  input.addEventListener('keydown', (e) => {
    if (component.readonly) return;
    const open = !list.hidden;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open && results.length) draw();
      if (results.length) highlight((active + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (open && results.length) highlight(active <= 0 ? results.length - 1 : active - 1);
    } else if (e.key === 'Enter' && open && active >= 0) {
      e.preventDefault(); // pick, don't submit the form
      pick(active);
    } else if (e.key === 'Escape') {
      if (open) {
        e.preventDefault();
        close();
      } else if (input.value) {
        e.preventDefault();
        input.value = '';
        selected = null;
        status.textContent = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
    } else if (e.key === 'Tab') close();
  });
  input.addEventListener('blur', () => close());

  if (isTrue(row['Make read only'])) component.setReadonly(true);
  return component;
}
