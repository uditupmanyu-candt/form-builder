/*
 * form options — one row of the `form-options` tab (the AEM "Form Option Group" dialog).
 *
 * Settings  ID, Element name, API Element Name (data path, if different from the element
 *           name), Type (Radio Group | Checkbox Group), Title, Description (rich text:
 *           blank line = paragraph, [text](url) = link), Source (static | endpoint),
 *           Reference Endpoint, Options (`Label | Value` per line), Required,
 *           Required Message, Collapsible on Mobile breakpoint
 * Display   Conditions, Logical Operator
 */
import {
  fieldFrame, isTrue, loadComponentCSS, makeCondition, normaliseOptions, parseOptions, text,
  uniqueId,
} from '../form-utils.js';
import { msg } from '../messages.js';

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

  const source = text(row.Source).toLowerCase() || 'static';
  const options = source === 'endpoint' && text(row['Reference Endpoint'])
    ? normaliseOptions(await ctx.fetchApi(text(row['Reference Endpoint'])))
    : parseOptions(row.Options);

  const list = document.createElement('div');
  list.className = 'fc-options-list';
  list.id = `${id}-options`;
  const controls = options.map((opt, i) => {
    const optionLabel = document.createElement('label');
    optionLabel.className = 'fc-option';
    const input = document.createElement('input');
    input.type = multiple ? 'checkbox' : 'radio';
    input.name = name;
    input.value = opt.value;
    input.id = `${id}-${i}`;
    if (required && !multiple) input.required = true;
    frame.describe(input);
    const span = document.createElement('span');
    span.className = 'fc-option-label';
    span.textContent = opt.label;
    optionLabel.append(span, input);
    list.append(optionLabel);
    return input;
  });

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
  fieldset.append(list, frame.error);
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
