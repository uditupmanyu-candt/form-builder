/*
 * form date — one row of the `form-date` tab (the AEM "Form Date" component).
 * Renders Month / Day / Year dropdowns like the source; the value is an ISO date (YYYY-MM-DD).
 *
 * Settings     ID, Title, Name, Start Year, End Year, Month Label, Day Label, Year Label
 * Constraints  Readonly, Lock if API not empty, Required, Required Message,
 *              Age Verification, Min Age, Max Age, Age Verification Message
 * About        Help Message (info icon), Description
 * Display      Conditions, Logical Operator
 */
import {
  fieldFrame, isTrue, loadComponentCSS, makeCondition, text, uniqueId,
} from '../form-utils.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];
const pad = (n) => String(n).padStart(2, '0');
const daysIn = (year, month) => new Date(Number(year) || 2000, Number(month) || 1, 0).getDate();

function selectOf(id, label, options) {
  const wrap = document.createElement('div');
  wrap.className = 'fc-date-part';
  const l = document.createElement('label');
  l.htmlFor = id;
  l.className = 'fc-date-part-label';
  l.textContent = label;
  const select = document.createElement('select');
  select.id = id;
  select.append(new Option('', ''));
  options.forEach(([value, name]) => select.append(new Option(name, value)));
  wrap.append(l, select);
  return { wrap, select };
}

export default async function create(row) {
  loadComponentCSS('form-date');
  const name = text(row.Name);
  const id = text(row.ID) ? `fc-${text(row.ID)}` : uniqueId(name);
  const required = isTrue(row.Required) && !isTrue(row.Readonly);
  const startYear = Number(text(row['Start Year'])) || 1900;
  const endYear = Number(text(row['End Year'])) || new Date().getFullYear();

  const el = document.createElement('div');
  el.className = 'fc-item fc-date';
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'fc-date-group';
  const frame = fieldFrame({
    id,
    label: text(row.Title) || name,
    required,
    helpMessage: text(row['Help Message']),
    description: text(row.Description),
    asGroup: true,
  });
  fieldset.append(frame.head);
  if (frame.tip) fieldset.append(frame.tip);
  if (frame.desc) fieldset.append(frame.desc);

  const month = selectOf(`${id}-month`, text(row['Month Label']) || 'Month', MONTHS.map((m, i) => [pad(i + 1), m]));
  const day = selectOf(`${id}-day`, text(row['Day Label']) || 'Day', Array.from({ length: 31 }, (_, i) => [pad(i + 1), String(i + 1)]));
  const years = [];
  for (let y = endYear; y >= startYear; y -= 1) years.push([String(y), String(y)]);
  const year = selectOf(`${id}-year`, text(row['Year Label']) || 'Year', years);
  const selects = [month.select, day.select, year.select];
  selects.forEach((s) => {
    frame.describe(s);
    if (required) s.required = true;
  });
  const parts = document.createElement('div');
  parts.className = 'fc-date-parts';
  parts.append(month.wrap, day.wrap, year.wrap);
  fieldset.append(parts, frame.error);
  el.append(fieldset);

  // keep Day within the chosen month
  const clampDays = () => {
    const max = daysIn(year.select.value, month.select.value);
    [...day.select.options].forEach((o) => { o.disabled = o.value !== '' && Number(o.value) > max; });
    if (Number(day.select.value) > max) day.select.value = '';
  };
  month.select.addEventListener('change', clampDays);
  year.select.addEventListener('change', clampDays);

  const component = {
    kind: 'form-date',
    id: text(row.ID),
    name,
    row,
    el,
    controls: selects,
    readonly: false,
    lockIfFilled: isTrue(row['Lock if API not empty']),
    visibleWhen: makeCondition(row.Conditions, row['Logical Operator']),
    getValue() {
      const [m, d, y] = selects.map((s) => s.value);
      return m && d && y ? `${y}-${m}-${d}` : null;
    },
    setValue(value) {
      const match = String(value ?? '').match(/^(\d{4})-(\d{2})-(\d{2})/);
      year.select.value = match ? match[1] : '';
      month.select.value = match ? match[2] : '';
      clampDays();
      day.select.value = match ? match[3] : '';
    },
    setReadonly(readonly) {
      this.readonly = readonly;
      selects.forEach((s) => {
        s.disabled = readonly || el.hidden;
        s.setAttribute('aria-readonly', String(readonly));
        if (readonly) s.required = false;
      });
      el.classList.toggle('is-readonly', readonly);
    },
    message() {
      if (this.readonly || el.hidden) return '';
      const filled = selects.filter((s) => s.value).length;
      if (!filled) return required ? (text(row['Required Message']) || 'Please enter a date') : '';
      if (filled < 3) return text(row['Required Message']) || 'Please choose a month, day and year';
      if (isTrue(row['Age Verification'])) {
        const born = new Date(`${this.getValue()}T00:00:00`);
        const now = new Date();
        let age = now.getFullYear() - born.getFullYear();
        if (now < new Date(now.getFullYear(), born.getMonth(), born.getDate())) age -= 1;
        const min = Number(text(row['Min Age']) || 0);
        const max = Number(text(row['Max Age']) || 0);
        if ((min && age < min) || (max && age > max)) {
          return text(row['Age Verification Message']) || `Age must be between ${min || 0} and ${max || 'any'}`;
        }
      }
      return '';
    },
    validate() {
      const msg = this.message();
      selects.forEach((s, i) => s.setCustomValidity(i === 0 ? msg : ''));
      frame.error.textContent = msg;
      return !msg;
    },
  };
  if (isTrue(row.Readonly)) component.setReadonly(true);
  return component;
}
