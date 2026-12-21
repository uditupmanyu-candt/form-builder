/*
 * form-container field checks — pure (no DOM, no imports of browser code), so the browser (the
 * form-text and form-file components) and the submit service (services/submit-service: the
 * server re-checks every answer) apply exactly the same rules.
 */
import { msg } from './messages.js';
import { isValidPhone, phoneCountry } from './phone.js';

const text = (v) => String(v ?? '').trim();

/**
 * The text field's Constraint values: input type, and the check (`re`, or `test(value, row,
 * opts)` where one regex isn't enough). `message` = the messages.js key.
 */
export const CONSTRAINTS = {
  name: { type: 'text', re: /^(?=.*\p{L})[\p{L}\p{M} '’-]+$/u, message: 'name' },
  email: { type: 'email', re: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/, message: 'email' },
  tel: { type: 'tel', re: /^\+?[\d\s().-]{10,}$/, message: 'tel' },
  phone: {
    type: 'tel',
    test: (v, row, opts) => isValidPhone(v, phoneCountry(row.Country, opts.defaultCountry)),
    message: 'phone',
  },
  zipcodeus: { type: 'text', re: /^\d{5}(-\d{4})?$/, message: 'zip' },
  number: { type: 'number', re: /^-?\d+(\.\d+)?$/, message: 'number' },
  url: { type: 'url', re: /^https?:\/\/\S+$/i, message: 'url' },
  password: { type: 'password' },
  text: { type: 'text' },
  // long text: a <textarea>, with every check a text field has
  textarea: { type: 'textarea' },
};

/** The constraint of a form-text row (unknown = text). */
export function constraintOf(row) {
  const key = text(row?.Constraint).replace(/[\s_-]+/g, '').toLowerCase() || 'text';
  return CONSTRAINTS[key] || CONSTRAINTS.text;
}

// a Pattern is only tried on values up to this length (longer = fails), so an author's
// expression can't hang the page (or the server) on a pasted wall of text
export const PATTERN_MAX_LENGTH = 1000;

/**
 * An author's Pattern cell → a RegExp that must match the WHOLE value, or null.
 * Accepts a bare expression (`[A-Z]{2}\d{4}`) or `/expression/i` (only the `i` flag). Built
 * with the RegExp constructor (no eval), Unicode mode first. An expression that can't be read
 * returns null and calls onProblem(reason): the field then skips its Pattern check.
 */
export function compilePattern(cell, onProblem = () => {}) {
  const raw = String(cell ?? '').trim();
  if (!raw) return null;
  const slashed = raw.match(/^\/(.+)\/([a-z]*)$/s);
  const body = slashed ? slashed[1] : raw;
  const flags = slashed ? slashed[2] : '';
  if (/[^i]/.test(flags)) {
    onProblem(`only the "i" flag is allowed, not "${flags}"`);
    return null;
  }
  const anchored = `^(?:${body.replace(/^\^/, '').replace(/(?<!\\)\$$/, '')})$`;
  let re = null;
  let reason = '';
  ['u', ''].some((extra) => {
    try {
      re = new RegExp(anchored, `${flags}${extra}`);
      return true;
    } catch (e) {
      reason = e.message;
      return false;
    }
  });
  if (!re) onProblem(reason);
  return re;
}

/**
 * What's wrong with a text field's value ('' = nothing), in the field's order: required →
 * format → Pattern → min / max characters → number range. The field's own message wins, else
 * the messages (site `messages` tab, else defaults).
 * @param {string} v      the value as typed
 * @param {object} row    the form-text row
 * @param {object} opts   { required, pattern (compilePattern()), defaultCountry }
 */
export function textProblem(v, row, { required = false, pattern = null, defaultCountry = '' } = {}) {
  const value = String(v ?? '');
  const constraint = constraintOf(row);
  if (!value.trim()) return required ? (text(row['Required Message']) || msg('required')) : '';
  const formatOk = constraint.test
    ? constraint.test(value.trim(), row, { defaultCountry })
    : !constraint.re || constraint.re.test(value.trim());
  if (!formatOk) return text(row['Constraint Message']) || msg(constraint.message);
  if (pattern && (value.length > PATTERN_MAX_LENGTH || !pattern.test(value.trim()))) {
    return text(row['Pattern Message']) || msg('pattern');
  }
  const min = Number(text(row['Min chars']) || 0);
  const max = Number(text(row['Max chars']) || 0);
  if (min && value.length < min) return text(row['Min chars message']) || msg('min-chars', { min });
  if (max && value.length > max) return text(row['Max chars message']) || msg('max-chars', { max });
  if (constraint.type === 'number') {
    const n = Number(value);
    const low = text(row['Min Value']);
    const high = text(row['Max Value']);
    // own message, else Constraint Message (how it worked before), else the default
    if (low && n < Number(low)) {
      return text(row['Min Value Message']) || text(row['Constraint Message']) || msg('min-value', { min: low });
    }
    if (high && n > Number(high)) {
      return text(row['Max Value Message']) || text(row['Constraint Message']) || msg('max-value', { max: high });
    }
  }
  return '';
}

/** Does a file ({ name, type }) match an Accept list (`.pdf`, `image/*`, `application/pdf`)? */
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

/** What's wrong with a file field's files ([{ name, type, size }]); '' = nothing. */
export function fileProblem(list, row, { required = false } = {}) {
  const multiple = /^(true|yes|x|1)$/i.test(text(row.Multiple));
  const accept = text(row.Accept);
  const maxMb = Number(text(row['Max Size'])) || 0;
  const maxFiles = multiple ? Math.max(1, Number.parseInt(text(row['Max Files']), 10) || 0) : 1;
  if (!list.length) return required ? (text(row['Required Message']) || msg('file-required')) : '';
  if (!multiple && list.length > 1) return msg('file-too-many', { max: 1 });
  if (multiple && maxFiles > 1 && list.length > maxFiles) return msg('file-too-many', { max: maxFiles });
  const wrongType = list.find((f) => !accepts(f, accept));
  if (wrongType) return msg('file-type', { name: wrongType.name, accept });
  const big = maxMb && list.find((f) => f.size > maxMb * 1024 * 1024);
  if (big) return msg('file-too-big', { name: big.name, max: maxMb });
  return '';
}
