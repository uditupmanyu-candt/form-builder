/*
 * Browser test of Phase B on the real form-container block: cascading lists, registered lists,
 * the lookup (keyboard, ARIA, Fill Map), long sheets, fallbacks, API requests with paths, and
 * asynchronous / cross-field brand checks.
 *   npm run test:sources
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

async function open(form, query = '') {
  const page = await browser.newPage();
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(`${url}/test/form?form=${encodeURIComponent(form)}${query}`);
  await page.waitForSelector('body[data-ready="true"]', { timeout: 15000 });
  await wait(200);
  return { page, requests };
}
const optionValues = (page, name) => page.$$eval(`.form-container select[name="${name}"] option`, (os) => os.map((o) => o.value));

try {
  /* ---- cascading lists, registered lists, lookup: samples/lookup-cascading.json ---- */
  {
    const { page, requests } = await open('/samples/lookup-cascading.json');
    report(JSON.stringify(await optionValues(page, 'state')) === '[""]', 'State waits for Country (only the empty choice)');
    await page.selectOption('[name="country"]', 'US');
    await wait(300);
    report(JSON.stringify(await optionValues(page, 'state')) === '["","TX","CA","NY"]', 'Country US → State lists TX, CA, NY', JSON.stringify(await optionValues(page, 'state')));
    await page.selectOption('[name="state"]', 'CA');
    await page.selectOption('[name="country"]', 'CA');
    await wait(300);
    report(JSON.stringify(await optionValues(page, 'state')) === '["","ON","QC","BC"]', 'Country CA → State reloads to ON, QC, BC');
    report(await page.$eval('[name="state"]', (s) => s.value) === '', 'the old choice "CA" (California) is cleared: not a Canadian province');
    const sheetCalls = requests.filter((r) => r.includes('/forms/lists/states.json')).length;
    report(sheetCalls === 1, 'the states sheet is read once and filtered in the browser', `${sheetCalls} request(s)`);

    const coach = await page.$$eval('[name="coachType"]', (is) => is.map((i) => i.value));
    report(coach.length === 6 && coach.includes('FT_PROF_COACH'), 'registered list (api) coach-types → 6 radio buttons', `${coach.length}`);
    const home = await optionValues(page, 'homeState');
    report(home.length === 52 && home.includes('TX'), 'registered list (sheet) us-states → 51 states + empty', `${home.length}`);

    // the lookup
    const box = page.locator('[name="schoolId"]');
    const attrs = await box.evaluate((i) => ({
      role: i.getAttribute('role'), auto: i.getAttribute('aria-autocomplete'), controls: !!document.getElementById(i.getAttribute('aria-controls')), expanded: i.getAttribute('aria-expanded'),
    }));
    report(attrs.role === 'combobox' && attrs.auto === 'list' && attrs.controls && attrs.expanded === 'false', 'lookup: role=combobox, aria-autocomplete=list, aria-controls → listbox, closed', JSON.stringify(attrs));
    await box.click();
    await box.pressSequentially('l', { delay: 30 });
    await wait(450);
    const minMsg = await page.locator('.fc-lookup-status').first().textContent();
    report(/at least 2/.test(minMsg), 'lookup: 1 character → "Type at least 2 characters"', minMsg);
    await box.pressSequentially('in', { delay: 30 });
    await wait(600);
    const found = await page.$$eval('.fc-lookup-option', (os) => os.map((o) => o.textContent));
    report(found.length === 2 && found.every((f) => /lin/i.test(f)), 'lookup: "lin" → 2 results containing "lin"', found.join(' | '));
    const status = await page.locator('.fc-lookup-status').first().textContent();
    report(/2 results/.test(status), 'lookup: status announces the count', status);
    await box.press('ArrowDown');
    const activeId = await box.getAttribute('aria-activedescendant');
    const selected = await page.$eval(`#${activeId}`, (o) => o.getAttribute('aria-selected'));
    report(!!activeId && selected === 'true', 'lookup: ↓ highlights the first result (aria-activedescendant, aria-selected)');
    await box.press('Enter');
    await wait(200);
    report(await box.inputValue() === 'Lincoln High School — Austin, TX', 'lookup: Enter picks it', await box.inputValue());
    report(await page.inputValue('[name="schoolCity"]') === 'Austin' && await page.inputValue('[name="schoolState"]') === 'TX', 'lookup: Fill Map fills School city / state');
    report(await box.getAttribute('aria-expanded') === 'false', 'lookup: list closes after picking');
    // must pick: typed text that isn't a result
    await box.fill('Somewhere else');
    await box.blur();
    await wait(100);
    const pickErr = await page.locator('#fc-school-error').textContent();
    report(pickErr.trim() === 'Please choose one of the results', 'lookup: Must Pick → typed text alone is refused', pickErr.trim());
    await box.click();
    await box.press('Escape');
    report(await box.inputValue() === '', 'lookup: Escape (list closed) clears the text');
    await page.close();
  }

  /* ---- long sheet, fallbacks, API with POST / GET and response paths ---- */
  {
    const { page, requests } = await open('/forms/tests/sources.json', '&lang=fr');
    const long = await optionValues(page, 'number');
    report(long.length === 2501 && long[2500] === '2500', 'a 2,500-row sheet: every row is offered (Edge Delivery returns 1,000 per request)', `${long.length - 1} rows`);
    const pages = requests.filter((r) => r.includes('/forms/lists/numbers.json'));
    report(pages.length === 3, 'read in 3 pages (offset 0, 1000, 2000)', pages.map((p) => new URL(p).search || '(first)').join(' '));
    const fb = await optionValues(page, 'fallback');
    const fbNote = await page.locator('#fc-broken-list-with-fallback-options-note').textContent();
    report(JSON.stringify(fb) === '["A","B"]' && /standard list/.test(fbNote), 'a list that fails → the static Options, with a note', `${JSON.stringify(fb)} "${fbNote}"`);
    const noneNote = await page.locator('#fc-missing-sheet-no-fallback-options-note').textContent();
    const noneCount = await page.locator('[name="nothing"]').count();
    report(noneCount === 0 && /couldn't load the choices/.test(noneNote), 'a sheet that fails, no Options → no choices, with a note', noneNote);
    const describedBy = await page.$eval('#fc-broken-list-with-fallback', (s) => s.getAttribute('aria-describedby') || '');
    report(describedBy.includes('options-note'), 'the note is linked to the field (aria-describedby)');
    const posted = await page.$$eval('[name="posted"] option', (os) => os.map((o) => `${o.value}=${o.textContent}`));
    report(JSON.stringify(posted) === '["region-north=region: north","lang-fr=lang: fr"]', 'API POST: params in the JSON body (urlParam:lang read), Items / Label / Value Path used', JSON.stringify(posted));
    const got = await page.$$eval('[name="got"] option', (os) => os.map((o) => o.value));
    report(JSON.stringify(got) === '["size-large"]', 'API GET: params as a query', JSON.stringify(got));
    const apiCalls = requests.filter((r) => r.includes('/api/options'));
    report(apiCalls.some((r) => r.includes('size=large')), 'GET request carries ?size=large', apiCalls.join(' '));
    await page.close();
  }

  /* ---- asynchronous and cross-field brand checks ---- */
  {
    const { page } = await open('/forms/tests/checks.json');
    const user = page.locator('[name="username"]');
    await user.click();
    await user.pressSequentially('taken', { delay: 60 }); // 5 keys within the debounce
    await wait(150);
    report(await page.evaluate(() => window.fcTestCalls.username) <= 1, 'asynchronous check waits for the typing pause', `${await page.evaluate(() => window.fcTestCalls.username)} call(s) while typing`);
    await wait(400); // the pause has passed: the check runs
    const checking = await page.locator('.fc-checking').first().textContent();
    const busy = await user.getAttribute('aria-busy');
    report(/Checking/.test(checking) && busy === 'true', 'while it runs: "Checking…" and aria-busy', `"${checking}" aria-busy=${busy}`);
    await wait(500);
    const err = (await page.locator('#fc-username-error').textContent()).trim();
    report(err === 'That username is already taken', 'its answer is shown as the field\'s error', err);
    report(await user.getAttribute('aria-busy') === null, 'aria-busy removed when done');
    await user.fill('free-name');
    await page.fill('[name="email"]', 'a@example.com');
    await page.fill('[name="confirmEmail"]', 'b@example.com');
    await page.locator('[name="confirmEmail"]').blur();
    const cross = (await page.locator('#fc-confirm-email-error').textContent()).trim();
    report(cross === 'The email addresses don\'t match', 'cross-field check reads the other answer (ctx.values)', cross);
    await page.fill('[name="confirmEmail"]', 'a@example.com');
    const before = await page.evaluate(() => window.fcTestCalls.username);
    await page.locator('button[type="submit"]').click(); // Save awaits the pending check
    await wait(800);
    const after = await page.evaluate(() => window.fcTestCalls.username);
    const userErr = (await page.locator('#fc-username-error').textContent()).trim();
    const done = await page.locator('.fc-status, .fc-button-status').allTextContents();
    report(after > before && userErr === '', 'Save runs and awaits the pending asynchronous check ("free-name" passes)', `calls ${before}→${after}`);
    // this test form has no API and nobody is signed in: past the checks, Save asks to sign in
    report(done.join(' ').includes('Sign in to save your changes.'), 'Save got past every check (then asks to sign in: the test form has no API)', done.join(' | '));
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(failures ? `\n${failures} check(s) failed.` : '\nAll option-source, lookup and brand-check checks passed.');
process.exitCode = failures ? 1 : 0;
