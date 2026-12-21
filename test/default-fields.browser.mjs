/*
 * Browser test of the default fields (samples/default-fields.json) on the real form-container
 * block: valid and invalid input for each field, the message shown, browser autofill hints,
 * and the same form in the Form Builder preview frame with "Preview as".
 *   npm run test:browser
 * Needs a Chromium for playwright-core (see test/a11y.mjs). Exit code 1 when a check fails.
 */
import { chromium } from 'playwright-core';
import { start } from './serve.mjs';

const FORM = '/samples/default-fields.json';
const { server, url } = await start();
const browser = await chromium.launch();
let failures = 0;
const report = (ok, label, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? '✔' : '✖'} ${label}${detail ? `  (${detail})` : ''}`);
};

/** Type a value into a text field, leave it, return its error text ('' = valid). */
async function errorAfterTyping(page, name, value) {
  const input = page.locator(`.form-container [name="${name}"]`);
  await input.fill(value);
  await input.blur();
  await page.waitForTimeout(50);
  return (await page.locator(`#${await input.getAttribute('id')}-error`).textContent()).trim();
}

/** Pick a date of birth, return its error text. */
async function errorForDate(page, y, m, d) {
  const id = 'fc-date-of-birth';
  await page.selectOption(`#${id}-year`, String(y));
  await page.selectOption(`#${id}-month`, String(m).padStart(2, '0'));
  await page.selectOption(`#${id}-day`, String(d).padStart(2, '0'));
  await page.locator(`#${id}-day`).blur();
  await page.locator('.form-container [name="firstName"]').focus(); // validate on leaving the group
  await page.waitForTimeout(50);
  return (await page.locator(`#${id}-error`).textContent()).trim();
}

const TEXT_CASES = [
  // [field name, value, expected error ('' = valid)]
  ['firstName', 'Mary-Jane', ''],
  ['firstName', 'José Luis', ''],
  ['firstName', 'O\'Brien', ''],
  ['firstName', 'R2D2', 'Please use letters, spaces, hyphens and apostrophes only'],
  ['lastName', 'Zoë-Smith', ''],
  ['lastName', '---', 'Please use letters, spaces, hyphens and apostrophes only'],
  ['email', 'taylor.morgan@example.com', ''],
  ['email', 'taylor@example', 'Please enter a valid email address'],
  ['email', 'taylor morgan@example.com', 'Please enter a valid email address'],
  ['phone', '(512) 555-0107', ''],
  ['phone', '+1 512 555 0107', ''],
  ['phone', '512.555.0107', ''],
  ['phone', '----------', 'Please enter a valid phone number'],
  ['phone', '012 555 0107', 'Please enter a valid phone number'],
  ['phone', '512 555 010', 'Please enter a valid phone number'],
  ['memberNumber', 'AB123456', ''],
  ['memberNumber', 'ab123456', 'Enter 2 capital letters and 6 digits, e.g. AB123456'],
  ['memberNumber', 'AB1234567', 'Enter 2 capital letters and 6 digits, e.g. AB123456'],
  ['ukPhoneOptional', '07700 900123', ''],
  ['ukPhoneOptional', '+44 7700 900123', ''],
  ['ukPhoneOptional', '(512) 555-0107', 'Please enter a valid phone number'],
];

try {
  /* ---- the block on a page ---- */
  const page = await browser.newPage();
  await page.goto(`${url}/test/form?form=${encodeURIComponent(FORM)}`);
  await page.waitForSelector('body[data-ready="true"]', { timeout: 15000 });

  for (const [name, value, expected] of TEXT_CASES) {
    const got = await errorAfterTyping(page, name, value);
    report(got === expected, `${name} = ${JSON.stringify(value)} → ${expected ? `"${expected}"` : 'valid'}`, got !== expected ? `got "${got}"` : '');
  }

  const now = new Date();
  report(await errorForDate(page, 2000, 1, 15) === '', 'date of birth 2000-01-15 → valid');
  const minor = await errorForDate(page, now.getFullYear() - 10, 6, 1);
  report(minor === 'Age must be between 18 and any', `date of birth ${now.getFullYear() - 10}-06-01 (age 10) → age message`, minor);
  const future = new Date(now.getFullYear(), 11, 31) > now
    ? await errorForDate(page, now.getFullYear(), 12, 31) : 'skipped (31 Dec is today)';
  report(future === 'The date can\'t be in the future' || future.startsWith('skipped'), `date of birth ${now.getFullYear()}-12-31 → future message`, future);

  // required: empty fields flagged on submit
  await page.reload();
  await page.waitForSelector('body[data-ready="true"]');
  await page.fill('.form-container [name="memberNumber"]', 'AB123456'); // enables the button
  await page.locator('.form-container button[type="submit"]').click();
  await page.waitForTimeout(200);
  const required = await page.locator('#fc-first-name-error').textContent();
  report(required.trim() === 'This field is required', 'empty First name on submit → "This field is required"', required.trim());

  // browser autofill hints
  const ac = await page.evaluate(() => Object.fromEntries(['first-name', 'last-name', 'email', 'phone', 'date-of-birth-month', 'date-of-birth-day', 'date-of-birth-year']
    .map((id) => [id, document.getElementById(`fc-${id}`)?.autocomplete])));
  const wanted = {
    'first-name': 'given-name', 'last-name': 'family-name', email: 'email', phone: 'tel', 'date-of-birth-month': 'bday-month', 'date-of-birth-day': 'bday-day', 'date-of-birth-year': 'bday-year',
  };
  Object.entries(wanted).forEach(([id, v]) => report(ac[id] === v, `autocomplete ${id} = ${v}`, ac[id] !== v ? `got "${ac[id]}"` : ''));
  const years = await page.$$eval('#fc-date-of-birth-year option', (o) => o.map((x) => Number(x.value)).filter(Boolean));
  report(Math.max(...years) === now.getFullYear(), `date of birth years end at ${now.getFullYear()} (no future years)`, `max ${Math.max(...years)}`);
  await page.close();

  /* ---- the Form Builder preview frame, with "Preview as" ---- */
  const preview = await browser.newPage();
  await preview.goto(`${url}/tools/form-builder/preview.html`);
  const workbook = await (await fetch(`${url}${FORM}`)).json();
  const badgeAs = async (persona) => preview.evaluate(async ({ wb, who }) => {
    const send = (m) => window.postMessage(m, window.location.origin);
    send({ type: 'fb-content', site: null });
    send({ type: 'fb-persona', name: who });
    send({
      type: 'fb-render', workbook: wb, map: {}, selected: '',
    });
    await new Promise((r) => { setTimeout(r, 1500); });
    return {
      badge: document.querySelector('.fc-persona')?.textContent || '',
      fields: document.querySelectorAll('.form-container input, .form-container select').length,
    };
  }, { wb: workbook, who: persona });
  const out = await badgeAs('signed-out');
  report(out.fields === 9 && out.badge.includes('Signed out'), 'builder preview, Preview as Signed out: form drawn, badge', `${out.fields} controls, "${out.badge}"`);
  const pro = await badgeAs('pro-plus-approved');
  report(pro.fields === 9 && pro.badge.includes('Pro Plus'), 'builder preview, Preview as Pro Plus member: form drawn, badge', `${pro.fields} controls, "${pro.badge}"`);
  await preview.close();
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} check(s) failed.` : '\nAll default-field checks passed.');
process.exitCode = failures ? 1 : 0;
