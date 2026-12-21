/*
 * End-to-end test of "Also send to": the real form-container block in Chromium posts to the
 * REAL submit service code (services/submit-service, its main() run by the test server at
 * /svc/submit the way I/O Runtime runs a raw-http web action). The service reads the published
 * test form from the test server, verifies the robot check with Cloudflare's Turnstile TEST
 * secret (always passes), sends email with the log adapter (nothing leaves the computer), adds
 * the row to a stand-in source API sheet, and calls a stand-in webhook.
 *   npm run test:service-e2e     (needs `npm install` in services/submit-service and a Chromium)
 * Exit code 1 when a check fails.
 */
import { createHmac } from 'node:crypto';
import { chromium } from 'playwright-core';
import { start } from './serve.mjs';
// the service's own code (not a package import: there is no build step)
/* eslint-disable import/no-relative-packages */
import { main } from '../services/submit-service/actions/submit/index.js';
import { outbox } from '../services/submit-service/lib/email/log.js';
/* eslint-enable import/no-relative-packages */

const SOURCE_API = 'https://source.test/org/sites/site/source';
const sheets = new Map();
const hooks = [];
const serviceCalls = [];
let nextAnswer = null; // a canned answer for the next call (to test how the form shows it)
let siteUrl = '';

/** The service's network: the test server and siteverify for real, the rest stand-ins. */
async function serviceFetch(url, init = {}) {
  const u = String(url);
  if (u.startsWith(siteUrl) || u.startsWith('https://challenges.cloudflare.com/')) return fetch(url, init);
  const method = (init.method || 'GET').toUpperCase();
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (u.startsWith(SOURCE_API)) {
    if (method === 'POST') {
      const sheet = JSON.parse(init.body);
      sheets.set(u.slice(SOURCE_API.length), { auth: init.headers.Authorization, sheet });
      return json({}, 201);
    }
    const hit = sheets.get(u.slice(SOURCE_API.length));
    return hit ? json(hit.sheet) : json({}, 404);
  }
  if (u.startsWith('https://hooks.example.com/')) {
    hooks.push({ url: u, headers: init.headers, body: init.body });
    return json({ ok: true });
  }
  return json({ message: `unexpected call to ${u}` }, 599);
}

/** /svc/submit: the request → web action params (raw-http) → main() → the response. */
async function submitRoute(req, res) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  const type = req.headers['content-type'] || '';
  serviceCalls.push({ method: req.method, contentType: type.split(';')[0], size: raw.length });
  let out;
  if (nextAnswer && req.method === 'POST') {
    out = nextAnswer;
    nextAnswer = null;
  } else {
    out = await main({
      SITES: JSON.stringify({
        'org/site': {
          origins: [siteUrl], formHost: siteUrl, sourceApi: SOURCE_API, sheetToken: 'test-sheet-token',
        },
      }),
      TURNSTILE_SECRET: '1x0000000000000000000000000000000AA',
      EMAIL_PROVIDER: 'log',
      EMAIL_FROM: 'forms@example.com',
      EMAIL_TO_DOMAINS: 'example.com',
      WEBHOOK_SECRET: 'test-hook-secret',
      WEBHOOK_HOSTS: 'hooks.example.com',
      __ow_method: req.method.toLowerCase(),
      __ow_headers: req.headers,
      // I/O Runtime: binary bodies base64, JSON as text
      __ow_body: type.startsWith('application/json') ? raw.toString('utf8') : raw.toString('base64'),
    }, { fetch: serviceFetch });
  }
  res.writeHead(out.statusCode, out.headers || {});
  res.end(out.body === undefined ? '' : JSON.stringify(out.body));
}

const { server, url } = await start(0, { routes: { '/svc/submit': submitRoute } });
siteUrl = url;
const browser = await chromium.launch();
let failures = 0;
const report = (ok, label, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? '✔' : '✖'} ${label}${detail ? `  (${detail})` : ''}`);
};
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const lastSent = async () => (await fetch(`${url}/api/last`)).json();
const statusOf = (page) => page.locator('.form-container .fc-status').allTextContents().then((t) => t.join(' ').trim());

async function open(form, query = '') {
  const page = await browser.newPage();
  page.on('pageerror', (e) => report(false, `page error: ${e.message}`));
  await page.goto(`${url}/test/form?form=${encodeURIComponent(form)}${query}`);
  await page.waitForSelector('body[data-ready="true"]', { timeout: 15000 });
  await wait(200);
  return page;
}
/** Wait for the Turnstile test key to give a NEW token (a token is good once): the token. */
const tokenOf = (page) => page.evaluate(() => document.querySelector('[name="cf-turnstile-response"]')?.value || '');
async function solved(page, previous = '') {
  for (let i = 0; i < 30; i += 1) {
    const token = await tokenOf(page); // eslint-disable-line no-await-in-loop
    if (token && token !== previous) return token;
    await wait(500); // eslint-disable-line no-await-in-loop
  }
  return '';
}
/** Press Send; wait for the service to be called (or not: `expectCall` false); the status. */
async function send(page, expectCall = true) {
  const before = serviceCalls.length;
  await page.locator('button[type="submit"]').click();
  for (let i = 0; expectCall && i < 40 && serviceCalls.length === before; i += 1) {
    await wait(250); // eslint-disable-line no-await-in-loop
  }
  await wait(expectCall ? 400 : 800);
  return statusOf(page);
}

try {
  /* ---- only "Also send to": email (+ PDF, + copy), sheet row, webhook ---- */
  {
    const page = await open('/forms/tests/service.json', '&utm_source=newsletter');
    await page.fill('[name="name"]', 'Ann Lee');
    await page.fill('[name="email"]', 'ann@example.com');
    await page.fill('[name="message"]', 'Hello, I would like to know more about coaching.');
    await page.setInputFiles('[name="attachment"]', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello world') });
    await page.check('[name="consent"]');
    let token = await solved(page);
    report(!!token, 'robot check (Turnstile test key) solved');
    const status = await send(page);
    report(/Thanks, sent/.test(status), 'the form says it was sent', status);
    report(serviceCalls.at(-1)?.contentType === 'multipart/form-data', 'with a file: multipart to the service', JSON.stringify(serviceCalls.at(-1)));
    report(await lastSent() === null, 'no API endpoint: nothing sent anywhere else');

    const [team, copy] = outbox;
    report(JSON.stringify(team?.to) === '["team@example.com"]', 'email to the team, only allowed domains (someone@elsewhere.org dropped)', JSON.stringify(team?.to));
    report(team?.subject === 'Contact from Ann Lee' && team?.replyTo === 'ann@example.com', 'subject from the answers, replies go to the visitor', `${team?.subject} / ${team?.replyTo}`);
    report(team?.attachments?.[0]?.contentType === 'application/pdf'
      && Buffer.from(team.attachments[0].content).subarray(0, 5).toString() === '%PDF-', 'a PDF of the answers attached');
    report(/Message: Hello, I would like/.test(team?.text) && /Attachment: notes\.txt/.test(team?.text) && !/^source:/im.test(team?.text), 'email lists the answers (labels), the file name, not the hidden value');
    report(JSON.stringify(copy?.to) === '["ann@example.com"]', 'a copy to the visitor (the form has a robot check)', JSON.stringify(copy?.to));

    const saved = sheets.get('/forms/submissions/service.json');
    const row = saved?.sheet?.data?.[0];
    report(saved?.auth === 'token test-sheet-token', 'sheet written with the site token (source API)', saved?.auth);
    report(row?.name === 'Ann Lee' && row?.source === 'newsletter' && row?.attachment === 'notes.txt' && row?.consent === 'true' && !('attachment.file' in row) && /^[0-9a-f-]{36}$/.test(row?.Reference || ''), 'the sheet row: answers, hidden value, file name, reference', JSON.stringify(row));

    const hook = hooks.at(-1);
    const signature = `sha256=${createHmac('sha256', 'test-hook-secret').update(hook?.body || '').digest('hex')}`;
    report(hook?.headers?.['X-Form-Signature'] === signature, 'webhook called and signed (X-Form-Signature)');
    report(JSON.parse(hook?.body || '{}').data?.email === 'ann@example.com' && JSON.parse(hook.body).files?.attachment?.[0] === 'notes.txt', 'webhook body: answers and file names', hook?.body?.slice(0, 120));

    /* how the form shows the service's other answers */
    nextAnswer = { statusCode: 400, headers: { 'Access-Control-Allow-Origin': url, 'Content-Type': 'application/json' }, body: { ok: false, errors: { email: 'x' } } };
    token = await solved(page, token);
    let s = await send(page);
    const focused = await page.evaluate(() => document.activeElement?.name);
    report(/Some answers need attention/.test(s) && focused === 'email', 'service refuses answers → message, focus on the first one', `${s} / focus ${focused}`);
    nextAnswer = { statusCode: 502, headers: { 'Access-Control-Allow-Origin': url, 'Content-Type': 'application/json' }, body: { ok: false, id: 'ref-123', failed: { email: 'x' } } };
    token = await solved(page, token);
    s = await send(page);
    report(/Your reference: ref-123/.test(s), 'partly sent → counts as received, with the reference', s);
    await page.close();
  }

  /* ---- an API save first, then the service; the robot token goes to the service only ---- */
  {
    outbox.length = 0;
    const page = await open('/forms/tests/service-api.json');
    await page.fill('[name="email"]', 'bo@example.com');
    report(!!(await solved(page)), 'robot check solved (API + service form)');
    const status = await send(page);
    const api = await lastSent();
    report(/Thanks, sent/.test(status), 'saved', status);
    report(api?.body?.email === 'bo@example.com' && !('captchaToken' in (api?.body || {})), 'the API gets the answers, not the one-time robot token', JSON.stringify(api?.body));
    report(serviceCalls.at(-1)?.contentType === 'application/json', 'no files: JSON to the service');
    const row = sheets.get('/forms/submissions/service-api.json')?.sheet?.data?.[0];
    report(row?.email === 'bo@example.com', 'the service verified the token and added the row', JSON.stringify(row));
    await page.close();
  }

  /* ---- a service address that isn't https: nothing is sent ---- */
  {
    const calls = serviceCalls.length;
    const page = await open('/forms/tests/service-bad.json');
    await page.fill('[name="email"]', 'cy@example.com');
    const status = await send(page, false);
    report(/can't send yet/.test(status) && serviceCalls.length === calls, 'a bad service address: "can\'t send yet", nothing sent', status);
    await page.close();
  }

  /* ---- the service refuses other origins (CORS preflight and POST) ---- */
  {
    const pre = await fetch(`${url}/svc/submit`, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } });
    const post = await fetch(`${url}/svc/submit`, {
      method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/json' }, body: '{"form":"/forms/tests/service"}',
    });
    report(pre.status === 403 && post.status === 403 && !pre.headers.get('access-control-allow-origin'), 'other sites: preflight and POST refused (403)');
  }
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} check(s) failed.` : '\nAll "Also send to" (submit service) checks passed.');
process.exitCode = failures ? 1 : 0;
