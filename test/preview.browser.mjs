/*
 * The Form Builder preview with "Preview as": every sample form × every test persona.
 *
 * For each pair it checks:
 * - the form is drawn, with the persona badge;
 * - a robot check shows as a placeholder;
 * - there are no page errors;
 * - pressing the form's button sends nothing outside this test server. The sample API keeps
 *   its save in the browser.
 *
 *   npm run test:preview
 * Needs a Chromium for playwright-core (see test/a11y.mjs). Exit code 1 when a check fails.
 */
import { chromium } from 'playwright-core';
import { start } from './serve.mjs';

const FORMS = ['/samples/default-fields.json', '/samples/lookup-cascading.json', '/samples/public-contact.json', '/samples/wizard.json'];

const { server, url } = await start();
const browser = await chromium.launch();
let failures = 0;
const report = (ok, label, detail = '') => {
  if (!ok) failures += 1;
  if (!ok || process.env.VERBOSE) console.log(`${ok ? '✔' : '✖'} ${label}${detail ? `  (${detail})` : ''}`);
};

const personas = (await (await fetch(`${url}/forms/sample-api/v1/profile/lightweight.json`)).json()).data;
const { origin } = new URL(url);
let pairs = 0;

try {
  for (const form of FORMS) {
    const workbook = await (await fetch(`${url}${form}`)).json(); // eslint-disable-line no-await-in-loop
    for (const p of personas) {
      pairs += 1;
      const page = await browser.newPage(); // eslint-disable-line no-await-in-loop
      const errors = [];
      const outside = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('request', (r) => {
        if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) outside.push(`${r.method()} ${r.url()}`);
      });
      await page.goto(`${url}/tools/form-builder/preview.html`); // eslint-disable-line no-await-in-loop
      // eslint-disable-next-line no-await-in-loop
      const out = await page.evaluate(async ({ wb, who }) => {
        const send = (m) => window.postMessage(m, window.location.origin);
        send({ type: 'fb-content', site: null });
        send({ type: 'fb-persona', name: who });
        send({
          type: 'fb-render', workbook: wb, map: {}, selected: '',
        });
        await new Promise((r) => { setTimeout(r, 1500); });
        const captcha = document.querySelector('.fc-captcha');
        return {
          badge: document.querySelector('.fc-persona')?.textContent || '',
          controls: document.querySelectorAll('.form-container input, .form-container select, .form-container textarea').length,
          captcha: captcha ? captcha.textContent.trim() : null,
        };
      }, { wb: workbook, who: p.ID });
      const label = `${form.split('/').pop()} as ${p.ID}`;
      report(out.controls > 0, `${label}: drawn`, `${out.controls} controls`);
      report(out.badge.includes(p.Label), `${label}: badge`, out.badge);
      if (workbook['form-container'].data[0].Captcha) {
        report(/appears here on the site/.test(out.captcha || ''), `${label}: robot check placeholder`, out.captcha);
      }
      // press the form's own submit (the wizard: its last-step button is waiting; skip)
      const submit = page.locator('.form-container button[type="submit"]:visible').first();
      // eslint-disable-next-line no-await-in-loop
      if (await submit.count() && await submit.isEnabled()) {
        await submit.click(); // eslint-disable-line no-await-in-loop
        await page.waitForTimeout(500); // eslint-disable-line no-await-in-loop
      }
      report(outside.length === 0, `${label}: nothing sent outside`, outside.join(', '));
      report(errors.length === 0, `${label}: no page errors`, errors.join('; '));
      await page.close(); // eslint-disable-line no-await-in-loop
    }
  }
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} check(s) failed (${pairs} form × persona previews).` : `\nAll ${pairs} form × persona previews passed (${FORMS.length} forms × ${personas.length} personas).`);
process.exitCode = failures ? 1 : 0;
