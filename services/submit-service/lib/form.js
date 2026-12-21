/*
 * The form, as PUBLISHED (the site's live sheet): which fields it has, its checks and its
 * "Also send to" settings. Everything the service acts on comes from here, never from the
 * request: a request can't add recipients, a sheet or a webhook.
 *
 * Form row columns (Form Builder → Also send to):
 *   Email To            comma-separated addresses (the team)
 *   Email Subject       may name fields in braces: "Contact from {name}"
 *   Email Reply-To Field  the field whose address replies go to (e.g. email)
 *   Email Copy To Field   also send the visitor a copy, to the address in this field (only on a
 *                       form with a robot check, so the service can't be used to send spam)
 *   Attach PDF          true: a PDF of the answers is attached to the email(s)
 *   Sheet               a sheet in the site's content to add a row to (/forms/submissions/x)
 *   Webhook             an https:// address to forward the submission to (host allow-listed)
 */
import { makeCondition } from '../../../blocks/form-container/conditions.js';
import {
  compilePattern, fileProblem, textProblem,
} from '../../../blocks/form-container/checks.js';
import { expandIncludes } from '../../../blocks/form-container/include.js';

const text = (v) => String(v ?? '').trim();
const isTrue = (v) => /^(true|yes|x|1)$/i.test(text(v));
const rows = (wb, tab) => {
  const key = Object.keys(wb || {}).find((k) => k.replace(/[\s_]+/g, '-').toLowerCase() === tab);
  return Array.isArray(wb?.[key]?.data) ? wb[key].data : [];
};
const getPath = (obj, path) => String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

/** A form path from the browser: a sheet path on the site, nothing else. */
export const safeFormPath = (p) => /^\/[a-z0-9][a-z0-9/_-]*$/i.test(p) && !p.includes('..');

/**
 * The published workbook, with its sub-forms (form-include) put in the way the block does it.
 * Sub-forms are read from the same site only.
 */
export async function fetchForm(site, formPath, fetchImpl = fetch) {
  const source = `${site.formHost}${formPath}.json`;
  const host = new URL(source).origin;
  const read = async (url) => {
    if (new URL(url).origin !== host) return null;
    const resp = await fetchImpl(url, { headers: { accept: 'application/json' } });
    return resp.ok ? resp.json() : null;
  };
  const wb = await read(source);
  if (!wb || !rows(wb, 'order').some((o) => /^form[\s_-]*include$/i.test(text(o.Component)))) return wb;
  return expandIncludes(wb, { source, load: (path) => read(new URL(path, source).href) });
}

/** The submitted form's row (the top form whose ID was sent, else the first top form). */
export function formRowOf(wb, formId) {
  const containers = rows(wb, 'form-container').filter((r) => text(r.ID));
  const isId = (id) => containers.some((c) => text(c.ID) === id);
  const tops = containers.filter((r) => !text(r.Parent) || !isId(text(r.Parent)));
  return tops.find((r) => text(r.ID) === formId) || tops[0] || null;
}

/** The "Also send to" settings of a form row. */
export function actionsOf(row) {
  const emails = text(row['Email To']).split(/[\s,;]+/).filter(Boolean);
  return {
    email: emails.length ? {
      to: emails,
      subject: text(row['Email Subject']),
      replyToField: text(row['Email Reply-To Field']),
      copyToField: text(row['Email Copy To Field']),
    } : null,
    pdf: isTrue(row['Attach PDF']),
    sheet: text(row.Sheet),
    webhook: text(row.Webhook),
    captcha: text(row.Captcha).toLowerCase(),
  };
}

const COMPONENTS = ['form-text', 'form-dropdown', 'form-options', 'form-date', 'form-lookup', 'form-consent', 'form-file', 'form-hidden'];
const nameOf = (kind, r) => text(kind === 'form-options' ? (r['API Element Name'] || r['Element name']) : r.Name);

/**
 * The form's fields with their labels, in order: [{ kind, name, label, row, section }].
 * Only the submitted top form's fields (by the order tab's containers).
 */
export function fieldsOf(wb, top) {
  const containers = rows(wb, 'form-container').filter((r) => text(r.ID));
  const inForm = new Set([text(top.ID)]);
  for (let grew = true; grew;) {
    grew = false;
    containers.forEach((c) => {
      if (!inForm.has(text(c.ID)) && inForm.has(text(c.Parent))) {
        inForm.add(text(c.ID));
        grew = true;
      }
    });
  }
  const byId = Object.fromEntries(COMPONENTS
    .map((k) => [k, new Map(rows(wb, k).map((r) => [text(r.ID), r]))]));
  return rows(wb, 'order').map((o) => {
    const kind = text(o.Component).replace(/[\s_]+/g, '-').toLowerCase();
    const r = byId[kind]?.get(text(o.ID));
    if (!r || !inForm.has(text(o.Container))) return null;
    const name = nameOf(kind, r);
    if (!name) return null;
    return {
      kind, name, label: text(r.Label || r.Title) || name, row: r, container: text(o.Container),
    };
  }).filter(Boolean);
}

/**
 * Re-check the answers the way the form did ('' = fine): checks.js for text and files, required
 * for the rest. A field (or its section) whose "Show when" doesn't hold for these answers was
 * hidden, so it isn't checked. Rules on visitor values can't be judged here: such fields aren't
 * required by the server.
 * @returns {{ [name]: message }}
 */
export function validate(wb, top, data, files, { defaultCountry = '' } = {}) {
  const errors = {};
  const containers = new Map(rows(wb, 'form-container').map((r) => [text(r.ID), r]));
  const valueOf = (name) => getPath(data, name);
  const readsVisitor = (r) => /(^|\s|not\s)visitor\./.test(text(r.Conditions));
  const shown = (r) => {
    if (readsVisitor(r)) return 'unknown';
    const test = makeCondition(r.Conditions, r['Logical Operator']);
    return !test || test(valueOf);
  };
  const sectionShown = (id) => {
    const parentOf = (c) => containers.get(text(c.Parent));
    for (let c = containers.get(id); c && text(c.ID) !== text(top.ID); c = parentOf(c)) {
      const s = shown(c);
      if (s !== true) return s;
    }
    return true;
  };
  fieldsOf(wb, top).forEach(({
    kind, name, row, container,
  }) => {
    const visible = [shown(row), sectionShown(container)];
    if (visible.includes(false)) return; // hidden: not sent, not checked
    const required = isTrue(row.Required) && !visible.includes('unknown')
      && !isTrue(row['Make read only']) && !isTrue(row.Readonly);
    const v = getPath(data, name);
    const empty = v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length);
    let problem = '';
    if (kind === 'form-text') {
      problem = textProblem(v === null || v === undefined ? '' : String(v), row, {
        required, pattern: compilePattern(row.Pattern), defaultCountry,
      });
    } else if (kind === 'form-file') {
      problem = fileProblem(files[name] || [], row, { required });
    } else if (required && empty) {
      problem = text(row['Required Message']) || 'This field is required';
    }
    if (problem) errors[name] = problem;
  });
  return errors;
}

/** The answers as label → value lines, in the form's order (emails, the PDF). */
export function answerLines(wb, top, data, files) {
  return fieldsOf(wb, top).filter((f) => f.kind !== 'form-hidden').map(({ kind, name, label }) => {
    let value = getPath(data, name);
    if (kind === 'form-file') value = (files[name] || []).map((f) => f.name).join(', ');
    else if (Array.isArray(value)) value = value.join(', ');
    else if (value === true) value = 'Yes';
    else if (value === false) value = 'No';
    return { label, value: value === undefined || value === null ? '' : String(value) };
  }).filter((l) => l.value !== '');
}
