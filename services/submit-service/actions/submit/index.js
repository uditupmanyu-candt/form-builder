/*
 * Form Builder submit service — an Adobe App Builder (I/O Runtime) web action.
 *
 * A form whose row has "Also send to" settings posts here (blocks/form-container/
 * submit-service.js). The action, in order:
 *   1. allows only the origins of the sites in SITES (CORS), and answers the preflight
 *   2. reads the request (JSON, or multipart with files; at most 1 MB)
 *   3. reads the form as PUBLISHED on that site (never trusting the request for what to do)
 *   4. verifies the robot check with its secret, when the form has one
 *   5. re-checks every answer with the form's own rules (blocks/form-container/checks.js)
 *   6. runs the actions: PDF (attached), email to the team, a copy to the visitor, a row in
 *      the site's sheet, the webhook
 * Answer: 200 { ok: true, id, done: { email, copy, sheet, webhook } }, or 4xx / 502
 * { ok: false, message, errors? (field → message), done? }.
 */
import { randomUUID } from 'node:crypto';
import { loadConfig, siteForOrigin } from '../../lib/config.js';
import { MAX_BODY, parseSubmission } from '../../lib/parse.js';
import {
  actionsOf, answerLines, fetchForm, formRowOf, safeFormPath, validate,
} from '../../lib/form.js';
import { verifyCaptcha } from '../../lib/captcha.js';
import {
  cleanAddress, emailAdapter, oneLine, renderEmail,
} from '../../lib/email/index.js';
import { answersPdf } from '../../lib/pdf.js';
import { appendRow, sheetRow } from '../../lib/sheet.js';
import { callWebhook } from '../../lib/webhook.js';

const lower = (h) => Object.fromEntries(Object.entries(h || {})
  .map(([k, v]) => [k.toLowerCase(), v]));
const getPath = (obj, path) => String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);

function reply(status, body, origin) {
  return {
    statusCode: status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}),
    },
    body,
  };
}

/** The web action's entry point. `deps` lets tests replace fetch. */
export async function main(params, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const config = loadConfig(params);
  const headers = lower(params.__ow_headers);
  const method = String(params.__ow_method || 'post').toLowerCase();
  const site = siteForOrigin(config.sites, headers.origin);
  const origin = site ? headers.origin : '';

  if (method === 'options') {
    return {
      statusCode: site ? 204 : 403,
      headers: site ? {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin',
      } : {},
    };
  }
  if (!site) return reply(403, { ok: false, message: 'This site may not send forms here.' });
  if (method !== 'post') return reply(405, { ok: false, message: 'Use POST.' }, origin);

  let sub;
  try {
    sub = await parseSubmission(params, headers);
  } catch (e) {
    return reply(e.status || 400, { ok: false, message: e.status === 413 ? `The submission is larger than ${MAX_BODY / 1048576} MB.` : 'The submission could not be read.' }, origin);
  }
  if (!safeFormPath(sub.form)) return reply(400, { ok: false, message: 'Unknown form.' }, origin);

  const wb = await fetchForm(site, sub.form, fetchImpl).catch(() => null);
  const top = wb && formRowOf(wb, sub.formId);
  if (!top) return reply(404, { ok: false, message: 'This form is not published.' }, origin);
  const act = actionsOf(top);
  if (!act.email && !act.sheet && !act.webhook) {
    return reply(400, { ok: false, message: 'This form has nothing to send to.' }, origin);
  }

  if (act.captcha) {
    const remoteIp = String(headers['x-forwarded-for'] || '').split(',')[0].trim();
    const secret = config.secrets[act.captcha];
    const check = await verifyCaptcha(act.captcha, sub.captchaToken, secret, remoteIp, fetchImpl);
    if (!check.ok) return reply(400, { ok: false, message: 'The robot check failed. Please try again.', reason: check.reason }, origin);
  }

  const errors = validate(wb, top, sub.data, sub.files, { defaultCountry: site.defaultCountry || '' });
  if (Object.keys(errors).length) {
    return reply(400, { ok: false, message: 'Some answers need attention.', errors }, origin);
  }

  const id = randomUUID();
  const submittedAt = new Date().toISOString();
  const title = String(top.Title || top['Aria Label'] || 'Form').trim();
  const lines = answerLines(wb, top, sub.data, sub.files);
  const page = String(sub.page).slice(0, 500);
  const done = {};
  const failed = {};
  const attempt = async (key, fn) => {
    try {
      done[key] = await fn();
    } catch (e) {
      failed[key] = e.message;
    }
  };

  if (act.email) {
    const { email } = config;
    const attachments = [];
    if (act.pdf) {
      await attempt('pdf', async () => {
        attachments.push({
          filename: `${title.replace(/[^\w-]+/g, '-').toLowerCase() || 'form'}-${id.slice(0, 8)}.pdf`,
          contentType: 'application/pdf',
          content: await answersPdf({
            title, lines, page, submittedAt, id,
          }),
        });
        return 'attached';
      });
    }
    const body = renderEmail({
      title, lines, page, submittedAt, id,
    });
    // the subject may name answers: "Contact from {name}" (one line, no header injection)
    const subject = oneLine((act.email.subject || `New submission: ${title}`)
      .replace(/\{([\w.]+)\}/g, (m, name) => String(getPath(sub.data, name) ?? '')));
    const replyTo = act.email.replyToField ? cleanAddress(getPath(sub.data, act.email.replyToField)) : '';
    const allowed = (a) => !email.toDomains.length || email.toDomains.includes(a.split('@')[1].toLowerCase());
    const to = act.email.to.map(cleanAddress).filter(Boolean).filter(allowed)
      .slice(0, email.maxRecipients);
    const adapter = emailAdapter(email.provider);
    await attempt('email', async () => {
      if (!to.length) throw new Error('No allowed "Email to" address');
      await adapter.send({
        from: email.from, to, replyTo, subject, text: body.text, html: body.html, attachments,
      }, config, fetchImpl);
      return `sent to ${to.length}`;
    });
    // a copy to the visitor: only on forms with a (verified) robot check, so nobody can use
    // the service to send mail to any address they type
    const copyTo = act.email.copyToField ? cleanAddress(getPath(sub.data, act.email.copyToField)) : '';
    if (copyTo && act.captcha) {
      await attempt('copy', async () => {
        await adapter.send({
          from: email.from, to: [copyTo], subject: oneLine(`Your copy: ${title}`), text: body.text, html: body.html, attachments,
        }, config, fetchImpl);
        return 'sent';
      });
    } else if (copyTo) failed.copy = 'A copy to the visitor needs a robot check on the form';
  }
  if (act.sheet) {
    await attempt('sheet', async () => {
      const r = await appendRow(site, act.sheet, sheetRow({
        data: sub.data, files: sub.files, page, submittedAt, id,
      }), fetchImpl);
      return `row ${r.rows}`;
    });
  }
  if (act.webhook) {
    await attempt('webhook', async () => {
      const files = Object.fromEntries(Object.entries(sub.files)
        .map(([k, l]) => [k, l.map((f) => f.name)]));
      const r = await callWebhook(act.webhook, {
        id, form: sub.form, page, submittedAt, data: sub.data, files,
      }, config.webhook, fetchImpl);
      return `answered ${r.status}`;
    });
  }

  if (Object.keys(failed).length) {
    // eslint-disable-next-line no-console
    console.error(`[submit-service] ${sub.form} ${id}: ${JSON.stringify(failed)}`);
    return reply(502, {
      ok: false, id, message: 'Your answers were received, but not everything could be sent. Please try again later.', done, failed,
    }, origin);
  }
  return reply(200, { ok: true, id, done }, origin);
}

export default main;
