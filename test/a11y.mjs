/*
 * Accessibility check (WCAG 2.1 A + AA, axe-core) of forms drawn by the real form-container
 * block, in a headless Chromium. Dev only: never shipped to sites.
 *
 *   npm run a11y                         the default forms (below)
 *   npm run a11y -- /samples/x.json …    these form sheets (paths on the test server)
 *
 * Each form is checked three times: as loaded, after pressing its first submit button with
 * every field empty (so the error messages show), and as a signed-in test visitor (?as=).
 * Needs a Chromium for playwright-core: `npx playwright-core install chromium` once (or
 * PLAYWRIGHT_BROWSERS_PATH pointing at one). Exit code 1 when any violation is found.
 */
import { createRequire } from 'node:module';
import { chromium } from 'playwright-core';
import { start } from './serve.mjs';

const require = createRequire(import.meta.url);
const AXE = require.resolve('axe-core/axe.min.js');
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const DEFAULT_FORMS = ['/samples/default-fields.json', '/samples/lookup-cascading.json', '/samples/public-contact.json', '/samples/wizard.json'];
const PERSONA = 'pro-plus-approved';

const forms = process.argv.slice(2).filter((a) => a.startsWith('/'));
const { server, url } = await start();
const browser = await chromium.launch();
let total = 0;

async function check(page, label) {
  await page.addScriptTag({ path: AXE });
  const result = await page.evaluate(async (tags) => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document.querySelector('main'), { runOnly: { type: 'tag', values: tags } });
    return {
      passes: r.passes.length,
      violations: r.violations.map((v) => ({
        id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 5),
      })),
    };
  }, TAGS);
  total += result.violations.length;
  console.log(`${result.violations.length ? '✖' : '✔'} ${label}: ${result.violations.length} violations, ${result.passes} rules passed`);
  result.violations.forEach((v) => {
    console.log(`    [${v.impact}] ${v.id}: ${v.help}`);
    v.nodes.forEach((n) => console.log(`        ${n}`));
  });
}

async function open(form, query = '') {
  const page = await browser.newPage();
  await page.goto(`${url}/test/form?form=${encodeURIComponent(form)}${query}`);
  await page.waitForSelector('body[data-ready="true"]', { timeout: 15000 });
  await page.waitForTimeout(300);
  return page;
}

try {
  // one page at a time, closed as soon as it is checked
  for (const form of (forms.length ? forms : DEFAULT_FORMS)) {
    let page = await open(form);
    await check(page, `${form} (as loaded)`);
    // errors on show: "!" in every visible text field (format errors), then submit once it is
    // enabled (forms enable it after a change), which flags the required fields too
    const inputs = page.locator('.form-container :is(input, textarea):visible:not([type=checkbox], [type=radio], [type=file], [readonly])');
    for (let i = 0; i < await inputs.count(); i += 1) {
      await inputs.nth(i).fill(await inputs.nth(i).getAttribute('type') === 'number' ? '99999999' : '!');
      await inputs.nth(i).blur();
    }
    const submit = page.locator('.form-container button[type="submit"]:enabled:visible').first();
    if (await submit.count()) await submit.click();
    await page.waitForTimeout(300);
    await check(page, `${form} (errors shown)`);
    await page.close();
    page = await open(form, `&as=${PERSONA}`);
    await check(page, `${form} (as ${PERSONA})`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(total ? `\n${total} accessibility violation(s).` : '\nNo accessibility violations (WCAG 2.1 A/AA, axe-core).');
process.exitCode = total ? 1 : 0;
