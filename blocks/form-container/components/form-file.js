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
import { msg } from '../messages.js';

/** Does a file match an Accept list (`.pdf`, `image/*`, `application/pdf`)? */
export function accepts(file, accept) {
  const rules = String(accept || '').split(',').map((a) => a.trim().toLowerCase()).filter(Boolean);
  if (!rules.length) return true;
  const fileName = String(file.name || '').toLowerCase();
  const type = String(file.type || '').toLowerCase();
  return rules.some((r) => {
    if (r.startsWith('.')) return fileName.endsWith(r);
    if (r.endsWith('/*')) return type.startsWith(r.slice(0, -1));
    return type === r;
  });
}

export default async function create(row) {
  loadComponentCSS('form-file');
  const name = text(row.Name);
  const id = text(row.ID) ? `fc-${text(row.ID)}` : uniqueId(name);
  const required = isTrue(row.Required);
  const multiple = isTrue(row.Multiple);
  const accept = text(row.Accept);
  const maxMb = Number(text(row['Max Size'])) || 0;
  const maxFiles = multiple ? Math.max(1, Number.parseInt(text(row['Max Files']), 10) || 0) : 1;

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
      const list = files();
      if (!list.length) return required ? (text(row['Required Message']) || msg('file-required')) : '';
      if (multiple && maxFiles > 1 && list.length > maxFiles) return msg('file-too-many', { max: maxFiles });
      const wrongType = list.find((f) => !accepts(f, accept));
      if (wrongType) return msg('file-type', { name: wrongType.name, accept });
      const big = maxMb && list.find((f) => f.size > maxMb * 1024 * 1024);
      if (big) return msg('file-too-big', { name: big.name, max: maxMb });
      return '';
    },
    validate() {
      const problem = this.message();
      input.setCustomValidity(problem);
      frame.error.textContent = problem;
      return !problem;
    },
  };
}
