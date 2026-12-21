/*
 * form file — one row of the `form-file` tab: file upload (AEM's File Attachment).
 *
 * Properties  ID, Label, Name, Hide Label, Multiple (true: several files), Max Files
 * Constraints Accept (file types: `.pdf, image/*, application/msword`; blank = any),
 *             Max Size (MB per file; blank = no limit here), Required, Required Message,
 *             Validator
 * About       Help Message (info icon), Description
 * Display     Conditions, Logical Operator, When hidden for visitor
 *
 * Files are sent as multipart/form-data (submit.js), whatever the form's Body Format, and are
 * never carried to a next form. These checks help the visitor; the server that receives the
 * files must check type and size again.
 */
import {
  fieldFrame, isTrue, loadComponentCSS, makeCondition, text, uniqueId,
} from '../form-utils.js';
import { accepts, fileProblem } from '../checks.js';

export { accepts }; // (tests and older imports)

export default async function create(row) {
  loadComponentCSS('form-file');
  const name = text(row.Name);
  const id = text(row.ID) ? `fc-${text(row.ID)}` : uniqueId(name);
  const required = isTrue(row.Required);
  const multiple = isTrue(row.Multiple);
  const accept = text(row.Accept);

  const el = document.createElement('div');
  el.className = 'fc-item fc-file';
  const frame = fieldFrame({
    id,
    label: text(row.Label) || name,
    required,
    helpMessage: text(row['Help Message']),
    description: text(row.Description),
    hideLabel: isTrue(row['Hide Label']),
  });
  const input = document.createElement('input');
  input.type = 'file';
  input.id = id;
  input.name = name;
  if (multiple) input.multiple = true;
  if (accept) input.accept = accept;
  if (required) input.required = true;
  frame.describe(input);
  el.append(frame.labelRow);
  if (frame.tip) el.append(frame.tip);
  if (frame.desc) el.append(frame.desc);
  el.append(input, frame.error);

  const files = () => [...(input.files || [])];
  return {
    kind: 'form-file',
    id: text(row.ID),
    name,
    row,
    el,
    controls: [input],
    readonly: false,
    lockIfFilled: false,
    visibleWhen: makeCondition(row.Conditions, row['Logical Operator']),
    getValue() {
      const list = files();
      if (multiple) return list;
      return list[0] || null;
    },
    /** Files can't be pre-filled; null (a reset, Clear Form) empties the field. */
    setValue(value) {
      if (value === null || value === undefined) input.value = '';
    },
    /** For "changed" checks: names, sizes and dates (a File would compare as {}). */
    snapshot() {
      return JSON.stringify(files().map((f) => `${f.name}:${f.size}:${f.lastModified}`));
    },
    setReadonly(readonly) {
      this.readonly = readonly;
      input.disabled = readonly || el.hidden;
      input.setAttribute('aria-readonly', String(readonly));
      el.classList.toggle('is-readonly', readonly);
    },
    message() {
      if (this.readonly || el.hidden) return '';
      // the shared checks (checks.js): the submit service applies the same ones
      return fileProblem(files(), row, { required });
    },
    validate() {
      const problem = this.message();
      input.setCustomValidity(problem);
      frame.error.textContent = problem;
      return !problem;
    },
  };
}
