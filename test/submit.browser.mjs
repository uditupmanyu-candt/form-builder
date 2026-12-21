/*
 * Browser test of Phase C on the real form-container block: public forms (no sign-in), GET,
 * form-urlencoded and multipart bodies, Request Headers (allowed and refused), the new field
 * types (long text, hidden, consent, file upload) and the robot check (Turnstile test key).
 * The test server's /api/echo records what arrived; /api/last returns it.
 *   npm run test:submit
 * Needs a Chromium for playwright-core (see test/a11y.mjs). Exit code 1 when a check fails.
 */
import { chromium } from 'playwright-core';
import { start } from './serve.mjs';

const { server, url } = await start();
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
  await page.goto(`${url}/test/form?form=${encodeURIComponent(form)}${query}`);
  await page.waitForSelector('body[data-ready="true"]', { timeout: 15000 });
  await wait(200);
  return page;
}
/** The error under the field saved as `name` (found through the field's own id). */
const err = async (page, name) => {
  const id = await page.locator(`.form-container [name="${name}"]`).first().getAttribute('id');
  return (await page.locator(`#${id}-error`).textContent()).trim();
};

try {
  /* ---- a public form, multipart with a file, headers ---- */
  {
    const page = await open('/forms/tests/public-multipart.json', '&utm_source=newsletter');
    const notice = await page.locator('.fc-notice').evaluate((n) => (n.hidden ? '' : n.textContent));
    report(notice === '', 'public form: no "please sign in" notice');
    report(await page.locator('.form-container textarea[name="message"]').count() === 1, 'long text: a <textarea>', `rows=${await page.getAttribute('textarea[name="message"]', 'rows')}`);
    report(await page.locator('input[type="hidden"][name="source"]').inputValue() === 'newsletter', 'hidden value from urlParam:utm_source');

    // checks: short message, consent not ticked, wrong file type, too big
    await page.fill('[name="name"]', 'Ann Lee');
    await page.fill('[name="message"]', 'Short');
    await page.locator('[name="message"]').blur();
    report(/at least 10/.test(await err(page, 'message')), 'long text keeps its checks (min characters)', await err(page, 'message'));
    await page.setInputFiles('[name="attachment"]', { name: 'tool.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') });
    await page.locator('[name="attachment"]').blur();
    report(/isn't an accepted file type/.test(await err(page, 'attachment')), 'file: wrong type refused', await err(page, 'attachment'));
    await page.setInputFiles('[name="attachment"]', { name: 'big.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(1024 * 1024 + 10) });
    await page.locator('[name="attachment"]').blur();
    report(/larger than 1 MB/.test(await err(page, 'attachment')), 'file: over Max Size refused', await err(page, 'attachment'));
    await page.locator('button[type="submit"]').click();
    await wait(300);
    report(/tick the box/.test(await err(page, 'consent')), 'consent: required box not ticked → message', await err(page, 'consent'));
    report((await lastSent()) === null, 'nothing sent while a field is invalid');

    // valid: send it
    await page.fill('[name="message"]', 'Hello, I would like to know more about coaching.');
    await page.setInputFiles('[name="attachment"]', { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello world') });
    await page.check('[name="consent"]');
    await page.locator('button[type="submit"]').click();
    await wait(600);
    const sent = await lastSent();
    report(sent?.method === 'POST' && sent?.contentType === 'multipart/form-data', 'sent as multipart POST', `${sent?.method} ${sent?.contentType}`);
    report(sent?.body?.name === 'Ann Lee' && sent?.body?.source === 'newsletter' && sent?.body?.formType === 'contact' && sent?.body?.consent === 'true' && /coaching/.test(sent?.body?.message), 'fields, hidden values and consent in the body', JSON.stringify(sent?.body));
    report(sent?.files?.[0]?.name === 'notes.txt' && sent.files[0].size === 11 && sent.files[0].field === 'attachment', 'the file arrives as a file part', JSON.stringify(sent?.files));
    report(sent?.headers?.['x-form-name'] === 'contact' && sent?.headers?.['x-source'] === 'newsletter', 'allowed headers sent (one from urlParam:)', JSON.stringify(sent?.headers));
    report(!sent?.headers?.authorization && !sent?.headers?.['x-api-key'], 'refused headers not sent: Authorization, X-Api-Key; no token (not signed in)');
    report(/Thanks, sent/.test(await statusOf(page)), 'public form saved without sign-in', await statusOf(page));
    await page.close();
  }

  /* ---- GET: the answers as a query, no body ---- */
  {
    const page = await open('/forms/tests/get.json');
    await page.fill('[name="q"]', 'tennis');
    await page.check('[name="levels"][value="1"]');
    await page.check('[name="levels"][value="3"]');
    await page.locator('button[type="submit"]').click();
    await wait(500);
    const sent = await lastSent();
    report(sent?.method === 'GET' && !sent?.contentType && sent?.body === null, 'GET: no body, no Content-Type', `${sent?.method} "${sent?.contentType}"`);
    report(sent?.query?.q === 'tennis' && sent?.query?.['filter.kind'] === 'school' && JSON.stringify(sent?.query?.levels) === '["1","3"]', 'GET: answers as query parameters (dots nest, a list repeats its key)', JSON.stringify(sent?.query));
    await page.close();
  }

  /* ---- form-urlencoded ---- */
  {
    const page = await open('/forms/tests/urlencoded.json');
    await page.fill('[name="contact.email"]', 'ann@example.com');
    await page.check('[name="news"]');
    await page.locator('button[type="submit"]').click();
    await wait(500);
    const sent = await lastSent();
    report(sent?.contentType === 'application/x-www-form-urlencoded' && sent?.body?.['contact.email'] === 'ann@example.com' && sent?.body?.news === 'yes', 'form-urlencoded body (consent Value "yes" when ticked)', `${sent?.contentType} ${JSON.stringify(sent?.body)}`);
    await page.close();
  }

  /* ---- Requires Sign-in blank: signed-in visitors only, as before ---- */
  {
    const before = JSON.stringify(await lastSent());
    const page = await open('/forms/tests/signin.json');
    await page.fill('[name="anything"]', 'x');
    await page.locator('button[type="submit"]').click();
    await wait(400);
    report(/Sign in to save your changes/.test(await statusOf(page)) && JSON.stringify(await lastSent()) === before, 'no Requires Sign-in column: signed out → "Sign in to save your changes.", nothing sent', await statusOf(page));
    await page.close();
  }

  /* ---- the robot check (Cloudflare Turnstile, test site key) ---- */
  {
    const page = await open('/forms/tests/captcha.json');
    await page.fill('[name="email"]', 'bot@example.com');
    let solved = false;
    for (let i = 0; i < 30 && !solved; i += 1) {
      await wait(500);
      solved = await page.evaluate(() => !!document.querySelector('[name="cf-turnstile-response"]')?.value);
    }
    report(solved, 'Turnstile widget loads and the test key solves it', solved ? '' : 'no token after 15 s (network?)');
    await page.locator('button[type="submit"]').click();
    await wait(700);
    const sent = await lastSent();
    report(typeof sent?.body?.captchaToken === 'string' && sent.body.captchaToken.length > 10 && sent.body.email === 'bot@example.com', 'the token is sent (captchaToken) for the server to verify', String(sent?.body?.captchaToken).slice(0, 30));
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} check(s) failed.` : '\nAll submit, field-type and robot-check checks passed.');
process.exitCode = failures ? 1 : 0;
