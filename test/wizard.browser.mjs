/*
 * Browser test of the wizard sample (samples/wizard.json): every phase in one public, three-step
 * form. Steps refuse to move on with errors; default fields (A); a show-when rule, a cascading
 * list and a lookup (B); long text, file, hidden value, consent and the robot check on the last
 * step only (C); saved to the sample API, then the closing screen.
 *   npm run test:wizard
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

try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${url}/test/form?form=${encodeURIComponent('/samples/wizard.json')}&utm_source=flyer`);
  await page.waitForSelector('body[data-ready="true"]', { timeout: 15000 });
  await wait(400);
  const counter = () => page.locator('.fc-wizard-counter').textContent().then((t) => t.trim());
  const captchaShown = () => page.locator('.fc-captcha').isVisible();
  const next = () => page.locator('.fc-wizard-next').click();

  /* step 1: default fields */
  report(await counter() === 'Step 1 of 3', 'starts on step 1 of 3', await counter());
  report(!(await captchaShown()), 'no robot check on step 1');
  await next();
  await wait(300);
  report(await counter() === 'Step 1 of 3' && await page.locator('.fc-wizard-step-error, [class*=step-error]').first().textContent() !== '', 'Next with empty fields: stays, says why');
  await page.fill('[name="firstName"]', 'Ann');
  await page.fill('[name="lastName"]', 'Lee');
  await page.fill('[name="email"]', 'ann@example.com');
  await page.fill('[name="phone"]', '555 123 4567');
  const dob = page.locator('.form-container select');
  await dob.nth(0).selectOption({ index: 3 });
  await dob.nth(1).selectOption({ index: 10 });
  await dob.nth(2).selectOption('1990');
  await next();
  await wait(400);
  report(await counter() === 'Step 2 of 3', 'valid step 1 → step 2', await counter());

  /* step 2: rule, cascading list, lookup */
  report(!(await page.locator('[name="years"]').isVisible()), '"Years coaching" hidden until Experienced');
  await page.check('[name="level"][value="EXPERIENCED"]');
  await wait(200);
  report(await page.locator('[name="years"]').isVisible(), 'shown after picking Experienced (show-when rule)');
  await page.fill('[name="years"]', '7');
  await page.selectOption('[name="country"]', 'CA');
  await wait(600);
  const states = await page.locator('[name="state"] option').allTextContents();
  report(states.includes('Ontario') && !states.includes('Texas'), 'State lists only the chosen country\'s (cascading)', `${states.length - 1} options`);
  await page.selectOption('[name="state"]', { label: 'Ontario' });
  await page.fill('[role="combobox"]', 'Lin');
  await page.waitForSelector('[role="option"]', { timeout: 5000 }).catch(() => {});
  const options = await page.locator('[role="option"]').count();
  report(options > 0, 'school lookup offers results', `${options}`);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await wait(300);
  const city = await page.locator('[name="schoolCity"]').inputValue();
  report(city !== '', 'picking a school fills its city (Fill Map)', city);
  await next();
  await wait(400);
  report(await counter() === 'Step 3 of 3', 'step 2 → step 3', await counter());

  /* step 3: long text, file, hidden, consent, robot check */
  report(await captchaShown(), 'the robot check shows on the last step');
  report(await page.locator('input[type="hidden"][name="source"]').inputValue() === 'flyer', 'hidden value from the link (utm_source)');
  await page.fill('[name="message"]', 'I coach juniors on weekends.');
  await page.setInputFiles('[name="attachment"]', { name: 'cv.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
  await page.check('[name="consent"]');
  let token = '';
  for (let i = 0; i < 30 && !token; i += 1) {
    await wait(500); // eslint-disable-line no-await-in-loop
    // eslint-disable-next-line no-await-in-loop
    token = await page.locator('[name="cf-turnstile-response"]').inputValue().catch(() => '');
  }
  report(!!token, 'Turnstile (test key) solved on the last step');
  await page.locator('.fc-wizard-nav button[type="submit"]').click();
  await wait(900);
  const result = await page.locator('.fc-section:not(.fc-step-inactive) > .fc-title').allTextContents();
  report(result.some((t) => /Thanks for signing up/.test(t)), 'saved (sample API) → the closing screen', result.join(' | '));
  report(!(await captchaShown()) && !(await page.locator('.fc-wizard-nav').isVisible()), 'closing screen: no buttons, no robot check');
  const saved = await page.evaluate(() => [
    ...Object.entries(sessionStorage), ...Object.entries(localStorage)]
    .map(([, v]) => v).find((v) => v.includes('ann@example.com')) || '');
  report(/"level":"EXPERIENCED"/.test(saved) && /"state":"ON"|Ontario/.test(saved) && /cv\.pdf/.test(saved) && /"source":"flyer"/.test(saved), 'what was saved: every step\'s answers, the file\'s name, the hidden value', saved.slice(0, 160));
  report(errors.length === 0, 'no page errors', errors.join('; '));
  await page.close();
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} check(s) failed.` : '\nAll wizard checks passed.');
process.exitCode = failures ? 1 : 0;
