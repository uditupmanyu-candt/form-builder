/*
 * form date — one row of the `form-date` tab (the AEM "Form Date" component).
 * Renders Month / Day / Year dropdowns like the source; the value is an ISO date (YYYY-MM-DD).
 *
 * Settings     ID, Title, Name, Start Year, End Year, Month Label, Day Label, Year Label,
 *              Autocomplete (`bday` = date of birth: the browser can fill all three parts)
 * Constraints  Readonly, Lock if API not empty, Required, Required Message,
 *              Age Verification, Min Age, Max Age, Age Verification Message
 * About        Help Message (info icon), Description
 * Display      Conditions, Logical Operator
 *
 * With Age Verification on, the date is a date of birth: a date in the future is refused
 * (message `date-future`), then the age must be within Min / Max Age.
 * Month names and the part labels come from the site's `messages` tab (messages.js).
 */
import {
  fieldFrame, isTrue, loadComponentCSS, makeCondition, text, uniqueId,
} from '../form-utils.js';
import { msg } from '../messages.js';

/** The 12 month names: the `date-months` message (comma-separated), else English. */
function monthNames() {
  const names = msg('date-months').split(',').map((m) => m.trim());
  return names.length === 12 && names.every(Boolean) ? names
    : ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
      'September', 'October', 'November', 'December'];
}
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

  const month = selectOf(`${id}-month`, text(row['Month Label']) || msg('date-month'), monthNames().map((m, i) => [pad(i + 1), m]));
  const day = selectOf(`${id}-day`, text(row['Day Label']) || msg('date-day'), Array.from({ length: 31 }, (_, i) => [pad(i + 1), String(i + 1)]));
  const years = [];
  for (let y = endYear; y >= startYear; y -= 1) years.push([String(y), String(y)]);
  const year = selectOf(`${id}-year`, text(row['Year Label']) || msg('date-year'), years);
  const selects = [month.select, day.select, year.select];
  // a date of birth: let the browser fill it (bday-month / bday-day / bday-year)
  if (/^bday$/i.test(text(row.Autocomplete))) {
    month.select.autocomplete = 'bday-month';
    day.select.autocomplete = 'bday-day';
    year.select.autocomplete = 'bday-year';
  }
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
      if (!filled) return required ? (text(row['Required Message']) || msg('date-required')) : '';
      if (filled < 3) return text(row['Required Message']) || msg('date-incomplete');
      if (isTrue(row['Age Verification'])) {
        const born = new Date(`${this.getValue()}T00:00:00`);
        const now = new Date();
        if (born > now) return msg('date-future');
        let age = now.getFullYear() - born.getFullYear();
        if (now < new Date(now.getFullYear(), born.getMonth(), born.getDate())) age -= 1;
        const min = Number(text(row['Min Age']) || 0);
        const max = Number(text(row['Max Age']) || 0);
        if ((min && age < min) || (max && age > max)) {
          return text(row['Age Verification Message'])
            || msg('age-range', { min: min || 0, max: max || msg('age-any') });
        }
      }
      return '';
    },
    validate() {
      const problem = this.message();
      selects.forEach((s, i) => s.setCustomValidity(i === 0 ? problem : ''));
      frame.error.textContent = problem;
      return !problem;
    },
  };
  if (isTrue(row.Readonly)) component.setReadonly(true);
  return component;
}
