/*
 * form-container "Also send to" — the form's save also goes to the submit service
 * (services/submit-service, an Adobe App Builder action), which sends the email (with a PDF),
 * adds a row to a sheet of the site and calls a webhook. The browser never holds a secret: the
 * service reads WHAT to do from the published form (these columns), not from the request.
 *
 * Form row columns (Form Builder → Also send to):
 *   Email To, Email Subject, Email Reply-To Field, Email Copy To Field, Attach PDF, Sheet,
 *   Webhook ... read by the service
 *   Submit Service ... the service's address (blank = the site setting `submit-service`)
 *
 * Request (no Request Headers, no sign-in token: the service doesn't use them):
 *   JSON       { form, formId, page, data, captchaToken }
 *   multipart  (files) a `submission` part with that JSON (files as { file, size, type }), plus
 *              one part per file named by its field
 */
import { describeFiles, flatten, hasFiles } from './submit.js';
import { text } from './form-utils.js';

/** The columns that make a form use the service. */
export const ALSO_SEND_COLUMNS = ['Email To', 'Sheet', 'Webhook'];
/** I/O Runtime takes at most 1 MB per request; files are sent with the answers. */
export const SERVICE_MAX_BYTES = 1024 * 1024;

/** Does this form row send to the service? */
export const usesService = (row) => ALSO_SEND_COLUMNS.some((c) => text(row?.[c]));

/** An https address (http only for this computer, for tests); '' when it isn't one. */
export function serviceAddress(value) {
  try {
    const u = new URL(text(value));
    const local = /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
    return u.protocol === 'https:' || (u.protocol === 'http:' && local) ? u.href : '';
  } catch {
    return '';
  }
}

/** The service for this form: { url, problem } ('' url = not used). */
export function serviceFor(row, settings = {}) {
  if (!usesService(row)) return { url: '', problem: '' };
  const raw = text(row['Submit Service']) || text(settings['submit-service']);
  if (!raw) return { url: '', problem: 'no-service' };
  const url = serviceAddress(raw);
  return { url, problem: url ? '' : 'bad-service' };
}

/** The workbook's path on the site (/forms/contact), from the block's link. */
export function formPathOf(source) {
  try {
    return new URL(source).pathname.replace(/\.json$/i, '');
  } catch {
    return '';
  }
}

const isFile = (v) => typeof File !== 'undefined' && v instanceof File;

/** Bytes of the files in the answers. */
export const fileBytes = (data) => flatten(data).filter(([, v]) => isFile(v))
  .reduce((sum, [, f]) => sum + f.size, 0);

/** The fetch() arguments for the service. */
export function serviceRequest(url, {
  form, formId, page, data, captchaToken = '',
}) {
  const submission = {
    form, formId, page, data: describeFiles(data), captchaToken,
  };
  if (!hasFiles(data)) {
    return {
      url,
      init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(submission) },
    };
  }
  const body = new FormData();
  body.append('submission', JSON.stringify(submission));
  flatten(data).filter(([, v]) => isFile(v)).forEach(([k, f]) => body.append(k, f, f.name));
  return { url, init: { method: 'POST', body } };
}

/**
 * The service's answer → what the form shows: { ok, key (messages.js), vars, fields }.
 * 502 with a reference = the answers arrived but something wasn't sent: the save counts as
 * done (sending again would save twice), with a note.
 */
export function serviceOutcome({ status, json }) {
  if (status >= 200 && status < 300 && json?.ok) return { ok: true, key: '' };
  if (status === 502 && json?.id) return { ok: true, key: 'service-partial', vars: { id: json.id } };
  if (status === 413) return { ok: false, key: 'service-too-large', vars: { max: SERVICE_MAX_BYTES / 1048576 } };
  if (status === 400 && json?.errors) return { ok: false, key: 'service-invalid', fields: Object.keys(json.errors) };
  // the robot check: the visitor's token was refused (expired, used) → do it again; a service
  // without the secret is the site's problem, not the visitor's
  if (status === 400 && json?.reason && !/no secret|unknown robot/.test(json.reason)) {
    return { ok: false, key: 'captcha-required', captcha: true };
  }
  return { ok: false, key: 'save-failed' };
}
