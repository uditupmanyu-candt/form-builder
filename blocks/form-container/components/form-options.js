/*
 * form options — one row of the `form-options` tab (the AEM "Form Option Group" dialog).
 *
 * Settings  ID, Element name, API Element Name (data path, if different from the element
 *           name), Type (Radio Group | Checkbox Group), Title, Description (rich text:
 *           blank line = paragraph, [text](url) = link), Source (static | datasource |
 *           endpoint | list), Datasource, Reference Endpoint, List, Request Method,
 *           Request Params, Items Path, Label Path, Value Path, Cache Minutes (see options.js),
 *           Options (`Label | Value` per line), Required,
 *           Required Message, Collapsible on Mobile breakpoint
 * Display   Conditions, Logical Operator
 */
import {
  fieldFrame, isTrue, loadComponentCSS, makeCondition, text, uniqueId,
} from '../form-utils.js';
import { msg } from '../messages.js';
import { loadOptions, optionSpec, optionsNote } from '../options.js';

export default async function create(row, ctx) {
  loadComponentCSS('form-options');
  const elementName = text(row['Element name']);
  const name = text(row['API Element Name']) || elementName;
  const multiple = /checkbox/i.test(text(row.Type));
  const id = text(row.ID) ? `fc-${text(row.ID)}` : uniqueId(elementName);
  const required = isTrue(row.Required);
  const label = text(row.Title) || elementName;

  const el = document.createElement('div');
  el.className = `fc-item fc-options ${multiple ? 'is-checkbox' : 'is-radio'}`;
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'fc-options-group';
  const frame = fieldFrame({
    id, label, required, description: text(row.Description), asGroup: true,
  });
  fieldset.append(frame.head);
  if (frame.desc) fieldset.append(frame.desc);

  const spec = optionSpec(row, ctx.lists || {});
  const note = optionsNote(id);
  const list = document.createElement('div');
  list.className = 'fc-options-list';
  list.id = `${id}-options`;
  const controls = []; // the inputs now (rebuilt when the list reloads)
  let readonlyNow = false;
  /** Draw the options, keeping the ticked ones that are still offered. */
  const draw = (result) => {
    const keep = new Set(controls.filter((c) => c.checked).map((c) => c.value));
    list.textContent = '';
    controls.length = 0;
    result.options.forEach((opt, i) => {
      const optionLabel = document.createElement('label');
      optionLabel.className = 'fc-option';
      const input = document.createElement('input');
      input.type = multiple ? 'checkbox' : 'radio';
      input.name = name;
      input.value = opt.value;
      input.id = `${id}-${i}`;
      if (required && !multiple) input.required = true;
      if (keep.has(opt.value)) input.checked = true;
      if (readonlyNow) {
        input.disabled = true;
        input.setAttribute('aria-readonly', 'true');
      }
      frame.describe(input);
      const span = document.createElement('span');
      span.className = 'fc-option-label';
      span.textContent = opt.label;
      optionLabel.append(span, input);
      list.append(optionLabel);
      controls.push(input);
    });
    list.removeAttribute('aria-busy');
    note.show(result, spec, controls);
  };
  draw(await loadOptions(spec, ctx, ctx.values?.() || {}));

  if (isTrue(row['Collapsible on Mobile breakpoint'])) {
    // collapses behind its title on mobile; always open from tablet up (see CSS)
    el.classList.add('is-collapsible', 'is-collapsed');
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'fc-collapse';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', list.id);
    toggle.setAttribute('aria-label', msg('show-options', { label }));
    toggle.addEventListener('click', () => {
      const collapsed = el.classList.toggle('is-collapsed');
      toggle.setAttribute('aria-expanded', String(!collapsed));
    });
    fieldset.append(toggle);
  }
  fieldset.append(list, note.el, frame.error);
  el.append(fieldset);

  return {
    kind: 'form-options',
    id: text(row.ID),
    name,
    row,
    el,
    controls,
    readonly: false,
    lockIfFilled: false,
    // the fields whose answers this list's request reads (it reloads when they change)
    dependsOn: spec.depends,
    async reloadOptions(values) {
      list.setAttribute('aria-busy', 'true');
      draw(await loadOptions(spec, ctx, values));
    },
    visibleWhen: makeCondition(row.Conditions, row['Logical Operator']),
    getValue() {
      if (multiple) return controls.filter((c) => c.checked).map((c) => c.value);
      return controls.find((c) => c.checked)?.value ?? null;
    },
    setValue(value) {
      // a list may also come as text: "A, B" or one per line (sample data sheets)
      const given = multiple && typeof value === 'string' ? value.split(/\s*[,\n]\s*/) : value;
      const values = (Array.isArray(given) ? given : [given]).filter((v) => v != null && v !== '').map(String);
      controls.forEach((c) => { c.checked = values.includes(c.value); });
    },
    setReadonly(readonly) {
      this.readonly = readonly;
      readonlyNow = readonly;
      controls.forEach((c) => {
        c.disabled = readonly || el.hidden;
        c.setAttribute('aria-readonly', String(readonly));
      });
      el.classList.toggle('is-readonly', readonly);
    },
    message() {
      if (this.readonly || el.hidden || !required) return '';
      const v = this.getValue();
      const empty = multiple ? !v.length : !v;
      return empty ? (text(row['Required Message']) || msg('select-required')) : '';
    },
    validate() {
      const problem = this.message();
      controls.forEach((c, i) => c.setCustomValidity(i === 0 ? problem : ''));
      frame.error.textContent = problem;
      return !problem;
    },
  };
}
