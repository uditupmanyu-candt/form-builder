/*
 * form hidden — one row of the `form-hidden` tab: a value sent with the form that the visitor
 * doesn't see (a campaign code, the page it came from, a fixed type).
 *
 * Properties  ID, Name, Value: plain text, or `urlParam:x` (the page address's ?x=…),
 *             `hashUrlParam:x`, `date:` (today, YYYY-MM-DD), `store:field` (a pre-filled value)
 * Display     Conditions, Logical Operator, When hidden for visitor (a hidden field whose rule
 *             doesn't hold is not sent, like any field)
 * Pre-fill can replace the value (its Name, like any field). Never put secrets here: the page
 * source shows it.
 */
import { makeCondition, resolveSource, text } from '../form-utils.js';

export default async function create(row, ctx) {
  const name = text(row.Name);
  const el = document.createElement('div');
  el.className = 'fc-item fc-hidden-field';
  const input = document.createElement('input');
  input.type = 'hidden';
  input.name = name;
  if (text(row.ID)) input.id = `fc-${text(row.ID)}`;
  const initial = resolveSource(text(row.Value), ctx.values?.() || {});
  input.value = initial === undefined || initial === null ? '' : String(initial);
  el.append(input);
  return {
    kind: 'form-hidden',
    id: text(row.ID),
    name,
    row,
    el,
    controls: [input],
    readonly: false,
    lockIfFilled: false,
    visibleWhen: makeCondition(row.Conditions, row['Logical Operator']),
    getValue() {
      return input.value === '' ? null : input.value;
    },
    setValue(value) {
      // pre-fill wins when it has a value; otherwise keep the authored one
      if (value !== null && value !== undefined && value !== '') input.value = String(value);
    },
    setReadonly(readonly) { this.readonly = readonly; },
    message: () => '',
    validate: () => true,
  };
}
