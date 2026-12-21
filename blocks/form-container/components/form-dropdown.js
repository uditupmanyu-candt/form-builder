/*
 * form dropdown — one row of the `form-dropdown` tab (the AEM "Form Dropdown" dialog).
 *
 * Properties  ID, Title, Name, Source (static | datasource | endpoint | list), Datasource (URL
 *             of a sheet / JSON list), Reference Endpoint (API path, called with the sign-in),
 *             List (a registered list), Request Method, Request Params, Items Path,
 *             Label Path, Value Path, Cache Minutes (see options.js),
 *             Options (`Label | Value` per line, for static), Add empty option,
 *             Automatically set the first option if the response is null, Readonly,
 *             Required, Required Message
 * About       Help Message (info icon), Description
 * Display     Conditions, Logical Operator
 */
import {
  fieldFrame, isTrue, loadComponentCSS, makeCondition, text, uniqueId,
} from '../form-utils.js';
import { msg } from '../messages.js';
import { loadOptions, optionSpec, optionsNote } from '../options.js';

export default async function create(row, ctx) {
  loadComponentCSS('form-dropdown');
  const name = text(row.Name);
  const id = text(row.ID) ? `fc-${text(row.ID)}` : uniqueId(name);
  const required = isTrue(row.Required) && !isTrue(row.Readonly);
  const setFirst = isTrue(row['Automatically set the first option if the response is null']);

  const el = document.createElement('div');
  el.className = 'fc-item fc-dropdown';
  const frame = fieldFrame({
    id,
    label: text(row.Title) || name,
    required,
    helpMessage: text(row['Help Message']),
    description: text(row.Description),
  });

  const select = document.createElement('select');
  select.id = id;
  select.name = name;
  if (required) select.required = true;
  frame.describe(select);
  const spec = optionSpec(row, ctx.lists || {});
  const note = optionsNote(id);
  /** Put a list of options in the select, keeping the choice when it is still offered. */
  const fill = (result) => {
    const keep = select.value;
    select.textContent = '';
    if (isTrue(row['Add empty option'])) select.append(new Option('', ''));
    result.options.forEach((o) => select.append(new Option(o.label, o.value)));
    // nothing chosen until the API (or the author's empty option) says otherwise
    if (keep && result.options.some((o) => o.value === keep)) select.value = keep;
    else select.selectedIndex = select.options[0]?.value === '' ? 0 : -1;
    select.removeAttribute('aria-busy');
    note.show(result, spec, [select]);
  };
  fill(await loadOptions(spec, ctx, ctx.values?.() || {}));

  el.append(frame.labelRow);
  if (frame.tip) el.append(frame.tip);
  if (frame.desc) el.append(frame.desc);
  const wrap = document.createElement('div');
  wrap.className = 'fc-select-wrap';
  wrap.append(select);
  el.append(wrap, note.el, frame.error);

  const component = {
    kind: 'form-dropdown',
    id: text(row.ID),
    name,
    row,
    el,
    controls: [select],
    readonly: false,
    lockIfFilled: false,
    // the fields whose answers this list's request reads (it reloads when they change)
    dependsOn: spec.depends,
    async reloadOptions(values) {
      select.setAttribute('aria-busy', 'true');
      fill(await loadOptions(spec, ctx, values));
    },
    visibleWhen: makeCondition(row.Conditions, row['Logical Operator']),
    getValue() {
      return select.value === '' ? null : select.value;
    },
    setValue(value, { fromApi } = {}) {
      const v = value == null ? '' : String(value);
      if ([...select.options].some((o) => o.value === v)) select.value = v;
      else select.selectedIndex = select.options[0]?.value === '' ? 0 : -1;
      if (fromApi && !v && setFirst) {
        const first = [...select.options].find((o) => o.value !== '');
        if (first) select.value = first.value;
      }
    },
    setReadonly(readonly) {
      this.readonly = readonly;
      // a select can't be readOnly: disable it (its value stays in the form data)
      select.disabled = readonly || el.hidden;
      if (readonly) select.required = false;
      select.setAttribute('aria-readonly', String(readonly));
      el.classList.toggle('is-readonly', readonly);
    },
    message() {
      if (this.readonly || el.hidden) return '';
      if (required && !select.value) return text(row['Required Message']) || msg('select-required');
      return '';
    },
    validate() {
      const problem = this.message();
      select.setCustomValidity(problem);
      frame.error.textContent = problem;
      return !problem;
    },
  };
  if (isTrue(row.Readonly)) component.setReadonly(true);
  return component;
}
