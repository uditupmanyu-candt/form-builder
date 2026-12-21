/* The submit service, end to end through main() with a fake network and the log email adapter. */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { main } from '../actions/submit/index.js';
import { outbox } from '../lib/email/log.js';
import { bodyBuffer } from '../lib/parse.js';
import {
  actionsOf, answerLines, formRowOf, safeFormPath, validate,
} from '../lib/form.js';
import { sheetRow, appendRow } from '../lib/sheet.js';
import { webhookAllowed } from '../lib/webhook.js';
import {
  cleanAddress, emailAdapter, oneLine, renderEmail,
} from '../lib/email/index.js';
import { answersPdf } from '../lib/pdf.js';
import { siteForOrigin, loadConfig } from '../lib/config.js';
import {
  contactForm, fakeNet, GOOD, jsonRequest, multipartRequest, ORIGIN, PARAMS, SITE,
} from './helpers.mjs';

// quiet the action's one-line logs
// eslint-disable-next-line no-console
console.log = () => {};
// eslint-disable-next-line no-console
console.error = () => {};

beforeEach(() => { outbox.length = 0; });

const clone = (o) => JSON.parse(JSON.stringify(o));

test('a good submission: email + copy with PDF, sheet row, signed webhook', async () => {
  const net = fakeNet();
  const res = await main(jsonRequest(GOOD), { fetch: net.fetch });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.ok, true);
  assert.equal(res.headers['Access-Control-Allow-Origin'], ORIGIN);
  assert.deepEqual(Object.keys(res.body.done).sort(), ['copy', 'email', 'pdf', 'sheet', 'webhook']);

  // email to the team: only allowed domains; subject from the answers; reply to the visitor
  const [team, copy] = outbox;
  assert.deepEqual(team.to, ['team@example.com']);
  assert.equal(team.subject, 'Contact from Ada Lovelace');
  assert.equal(team.replyTo, 'ada@example.com');
  assert.equal(team.attachments.length, 1);
  assert.equal(team.attachments[0].contentType, 'application/pdf');
  assert.equal(team.attachments[0].content.subarray(0, 5).toString(), '%PDF-');
  assert.match(team.text, /Your name: Ada Lovelace/);
  assert.doesNotMatch(team.text, /Source/, 'hidden fields are not in the email');
  assert.deepEqual(copy.to, ['ada@example.com']);

  // robot check verified with the secret and the visitor's IP
  const verify = net.calls.find((c) => c.url.includes('siteverify'));
  assert.match(verify.body, /secret=1x0000000000000000000000000000000AA/);
  assert.match(verify.body, /response=XXXX.DUMMY.TOKEN.XXXX/);
  assert.match(verify.body, /remoteip=203.0.113.9/);

  // sheet row through the source API with the site's token
  const sheet = net.sheets.get(`${SITE.sourceApi}/forms/submissions/contact.json`);
  assert.equal(sheet.data.length, 1);
  assert.equal(sheet.data[0].Reference, res.body.id);
  assert.equal(sheet.data[0].name, 'Ada Lovelace');
  const write = net.calls.find((c) => c.method === 'POST' && c.url.startsWith(SITE.sourceApi));
  assert.equal(write.headers.Authorization, 'token sheet-token');

  // webhook: signed with WEBHOOK_SECRET
  const hook = net.calls.find((c) => c.url === 'https://hooks.example.com/in');
  const expected = `sha256=${createHmac('sha256', 'hook-secret').update(hook.body).digest('hex')}`;
  assert.equal(hook.headers['X-Form-Signature'], expected);
  assert.equal(JSON.parse(hook.body).data.email, 'ada@example.com');
});

test('a second submission adds a row and keeps the columns', async () => {
  const net = fakeNet();
  await main(jsonRequest(GOOD), { fetch: net.fetch });
  const second = clone(GOOD);
  second.data.topic = 'other';
  second.data.other = 'More details';
  const res = await main(jsonRequest(second), { fetch: net.fetch });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  const sheet = net.sheets.get(`${SITE.sourceApi}/forms/submissions/contact.json`);
  assert.equal(sheet.data.length, 2);
  assert.equal(sheet.data[0].other, '', 'old rows get the new column, blank');
  assert.equal(sheet.data[1].other, 'More details');
});

test('preflight: allowed origin 204, other origins 403', async () => {
  const ok = await main(jsonRequest(GOOD, { method: 'options' }), {});
  assert.equal(ok.statusCode, 204);
  assert.equal(ok.headers['Access-Control-Allow-Origin'], ORIGIN);
  const no = await main(jsonRequest(GOOD, { method: 'options', origin: 'https://evil.example' }), {});
  assert.equal(no.statusCode, 403);
  assert.equal(no.headers['Access-Control-Allow-Origin'], undefined);
});

test('refused: unknown origin, GET, bad form path, unpublished form, nothing to send', async () => {
  const net = fakeNet();
  const evil = await main(jsonRequest(GOOD, { origin: 'https://evil.example' }), { fetch: net.fetch });
  assert.equal(evil.statusCode, 403);
  assert.equal(net.calls.length, 0, 'nothing fetched for an unknown origin');

  assert.equal((await main(jsonRequest(GOOD, { method: 'get' }), { fetch: net.fetch })).statusCode, 405);

  const traversal = { ...GOOD, form: '/forms/../secret' };
  assert.equal((await main(jsonRequest(traversal), { fetch: net.fetch })).statusCode, 400);
  const absolute = { ...GOOD, form: 'https://evil.example/form' };
  assert.equal((await main(jsonRequest(absolute), { fetch: net.fetch })).statusCode, 400);

  const missing = { ...GOOD, form: '/forms/nope' };
  assert.equal((await main(jsonRequest(missing), { fetch: net.fetch })).statusCode, 404);

  const plain = fakeNet({
    form: contactForm({
      'Email To': '', Sheet: '', Webhook: '', Captcha: '',
    }),
  });
  const none = await main(jsonRequest(GOOD), { fetch: plain.fetch });
  assert.equal(none.statusCode, 400);
  assert.match(none.body.message, /nothing to send/);
});

test('the request cannot add recipients, sheets or webhooks', async () => {
  const net = fakeNet();
  const sneaky = {
    ...clone(GOOD),
    'Email To': 'attacker@evil.example',
    emailTo: 'attacker@evil.example',
    sheet: '/other',
    webhook: 'https://evil.example',
  };
  const res = await main(jsonRequest(sneaky), { fetch: net.fetch });
  assert.equal(res.statusCode, 200);
  assert.ok(outbox.every((m) => m.to.every((a) => !a.includes('evil'))));
  assert.ok(net.calls.every((c) => !c.url.includes('evil')));
});

test('robot check refused → 400, nothing sent', async () => {
  const net = fakeNet({ captchaOk: false });
  const res = await main(jsonRequest(GOOD), { fetch: net.fetch });
  assert.equal(res.statusCode, 400);
  assert.match(res.body.reason, /invalid-input-response/);
  assert.equal(outbox.length, 0);
  const noToken = await main(jsonRequest({ ...GOOD, captchaToken: '' }), { fetch: fakeNet().fetch });
  assert.equal(noToken.statusCode, 400);
});

test('server re-checks the answers with the form rules', async () => {
  const net = fakeNet();
  const bad = clone(GOOD);
  bad.data.email = 'not-an-email';
  delete bad.data.name;
  bad.data.topic = 'other'; // "Tell us more" is shown and required now
  const res = await main(jsonRequest(bad), { fetch: net.fetch });
  assert.equal(res.statusCode, 400);
  assert.deepEqual(Object.keys(res.body.errors).sort(), ['email', 'name', 'other']);
  assert.equal(outbox.length, 0);
  assert.ok(!net.calls.some((c) => c.method === 'POST' && c.url.startsWith(SITE.sourceApi)));
});

test('validate: hidden fields skipped; visitor-only sections not required', () => {
  const wb = contactForm();
  const top = formRowOf(wb, 'contact');
  // "other" is hidden (topic != other) and "code" is in a members-only section: neither required
  assert.deepEqual(validate(wb, top, GOOD.data, {}), {});
  // a value that IS sent for a visitor-only field is still checked for format: none here
  assert.deepEqual(validate(wb, top, { ...GOOD.data, topic: '' }, {}), { topic: 'This field is required' });
});

test('files: multipart parts are read, checked (type, size) and named in the sheet', async () => {
  const net = fakeNet();
  const pdf = Buffer.from('%PDF-1.4 tiny');
  const req = await multipartRequest({ ...GOOD, data: { ...GOOD.data, cv: { file: 'cv.pdf' } } }, [
    {
      field: 'cv', name: 'cv.pdf', type: 'application/pdf', content: pdf,
    },
  ]);
  const res = await main(req, { fetch: net.fetch });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  const sheet = net.sheets.get(`${SITE.sourceApi}/forms/submissions/contact.json`);
  assert.equal(sheet.data[0].cv, 'cv.pdf');
  assert.match(outbox[0].text, /CV: cv.pdf/);

  const wrong = await multipartRequest(GOOD, [{
    field: 'cv', name: 'cv.exe', type: 'application/octet-stream', content: Buffer.from('MZ'),
  }]);
  const refused = await main(wrong, { fetch: fakeNet().fetch });
  assert.equal(refused.statusCode, 400);
  assert.ok(refused.body.errors.cv);
});

test('too large → 413; not JSON or multipart → 415', async () => {
  const big = jsonRequest({ ...GOOD, data: { ...GOOD.data, other: 'x'.repeat(1024 * 1024) } });
  assert.equal((await main(big, { fetch: fakeNet().fetch })).statusCode, 413);
  const text = { ...jsonRequest(GOOD) };
  text.__ow_headers = { ...text.__ow_headers, 'content-type': 'text/plain' };
  assert.equal((await main(text, { fetch: fakeNet().fetch })).statusCode, 415);
});

test('a failing action → 502 with what failed and what was done', async () => {
  const net = fakeNet({ hookStatus: 500 });
  const res = await main(jsonRequest(GOOD), { fetch: net.fetch });
  assert.equal(res.statusCode, 502);
  assert.match(res.body.failed.webhook, /500/);
  assert.ok(res.body.done.email && res.body.done.sheet);
});

test('a copy to the visitor needs a robot check on the form', async () => {
  const net = fakeNet({ form: contactForm({ Captcha: '' }) });
  const res = await main(jsonRequest({ ...GOOD, captchaToken: '' }), { fetch: net.fetch });
  assert.equal(res.statusCode, 502);
  assert.match(res.body.failed.copy, /robot check/);
  assert.equal(outbox.length, 1, 'only the team email');
});

test('JSON body as text or base64; multipart as base64', () => {
  const s = '{"a":1}';
  assert.equal(bodyBuffer({ __ow_body: s }, 'application/json').toString(), s);
  assert.equal(bodyBuffer({ __ow_body: Buffer.from(s).toString('base64') }, 'application/json').toString(), s);
  assert.equal(bodyBuffer({ __ow_body: Buffer.from('x').toString('base64') }, 'multipart/form-data; boundary=b').toString(), 'x');
});

test('helpers: paths, addresses, subjects, HTML escaping, webhook hosts', () => {
  assert.ok(safeFormPath('/forms/contact'));
  ['forms/contact', '/forms/../x', '//evil.example/x', '/forms/a b', '/forms/x.json'].forEach((p) => assert.ok(!safeFormPath(p), p));
  assert.equal(cleanAddress('ada@example.com'), 'ada@example.com');
  ['Ada <ada@example.com>', 'a@b.com\r\nBcc: x@y.com', 'a@b', 'a,b@c.com'].forEach((a) => assert.equal(cleanAddress(a), '', a));
  assert.equal(oneLine('Hi\r\nBcc: x@y.com'), 'Hi Bcc: x@y.com');
  const { html } = renderEmail({
    title: '<b>T</b>', lines: [{ label: 'L', value: '<script>x</script>' }], page: 'p', submittedAt: 't', id: 'i',
  });
  assert.ok(!html.includes('<script>') && html.includes('&lt;script&gt;'));
  assert.ok(webhookAllowed('https://hooks.example.com/x', ['hooks.example.com']));
  assert.ok(!webhookAllowed('http://hooks.example.com/x', ['hooks.example.com']));
  assert.ok(!webhookAllowed('https://hooks.example.com.evil.example/x', ['hooks.example.com']));
  assert.throws(() => emailAdapter('pigeon'), /graph, sendgrid, smtp, log/);
  assert.equal(siteForOrigin(loadConfig(PARAMS).sites, `${ORIGIN}/`).id, 'org/site');
  assert.equal(siteForOrigin(loadConfig(PARAMS).sites, 'https://evil.example'), null);
  assert.deepEqual(loadConfig({ SITES: 'not json' }).sites, {});
});

test('actionsOf and answerLines read the published form', () => {
  const wb = contactForm();
  const top = formRowOf(wb, 'whatever'); // unknown id → the first top form
  assert.equal(top.ID, 'contact');
  const act = actionsOf(top);
  assert.deepEqual(act.email.to, ['team@example.com', 'someone@elsewhere.org']);
  assert.equal(act.pdf, true);
  assert.equal(act.captcha, 'turnstile');
  const lines = answerLines(wb, top, { ...GOOD.data, topic: ['a', 'b'] }, {});
  assert.deepEqual(lines.map((l) => l.label), ['Your name', 'Email', 'Topic']);
  assert.equal(lines[2].value, 'a, b');
});

test('sheetRow flattens answers; an answer called Reference keeps the real reference', () => {
  const row = sheetRow({
    data: { a: { b: 1 }, list: ['x', 'y'], Reference: 'fake' },
    files: { f: [{ name: 'one.pdf' }, { name: 'two.pdf' }] },
    page: 'p',
    submittedAt: 't',
    id: 'real',
  });
  assert.equal(row.Reference, 'real');
  assert.equal(row['Reference (answer)'], 'fake');
  assert.equal(row['a.b'], '1');
  assert.equal(row.list, 'x, y');
  assert.equal(row.f, 'one.pdf, two.pdf');
});

test('appendRow retries when another write wins, and refuses bad sheet paths', async () => {
  let reads = 0;
  const lost = async (url, init = {}) => {
    if ((init.method || 'GET') === 'POST') return new Response('{}', { status: 201 });
    reads += 1;
    // the read-back of the first attempt doesn't have our row (someone else wrote)
    const data = reads >= 4 ? [{ Reference: 'r1' }] : [];
    return new Response(JSON.stringify({ data }), { status: 200 });
  };
  const r = await appendRow(SITE, '/forms/s', { Reference: 'r1' }, lost);
  assert.equal(r.rows, 1);
  assert.ok(reads >= 4, 'retried');
  await assert.rejects(appendRow(SITE, '/../x', {}, lost), /not a path/);
  await assert.rejects(appendRow({ ...SITE, sheetToken: '' }, '/forms/s', {}, lost), /sheetToken/);
});

test('sub-forms (form-include) are checked and listed; other hosts are never read', async () => {
  const form = contactForm();
  form['form-include'] = {
    data: [
      { ID: 'addr', Source: '/forms/shared/address.json' },
      { ID: 'far', Source: 'https://evil.example/forms/x.json' },
    ],
  };
  form.order.data.push(
    { Container: 'contact', Component: 'form include', ID: 'addr' },
    { Container: 'contact', Component: 'form include', ID: 'far' },
  );
  const address = {
    'form-container': { data: [{ ID: 'address', Title: 'Address' }] },
    'form-text': {
      data: [{
        ID: 'city', Name: 'address.city', Label: 'City', Required: 'true',
      }],
    },
    order: { data: [{ Container: 'address', Component: 'form-text', ID: 'city' }] },
  };
  const pages = { [`${SITE.formHost}/forms/shared/address.json`]: address };
  const net = fakeNet({ form, pages });
  const missing = await main(jsonRequest(GOOD), { fetch: net.fetch });
  assert.equal(missing.statusCode, 400);
  assert.deepEqual(Object.keys(missing.body.errors), ['address.city']);
  assert.ok(!net.calls.some((c) => c.url.includes('evil')));

  const ok = clone(GOOD);
  ok.data.address = { city: 'Pune' };
  const res = await main(jsonRequest(ok), { fetch: fakeNet({ form, pages }).fetch });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.match(outbox[0].text, /City: Pune/);
});

test('the PDF handles long answers and characters outside WinAnsi', async () => {
  const bytes = await answersPdf({
    title: 'Form ✓',
    lines: [{ label: 'Long', value: 'word '.repeat(2000) }, { label: 'Hindi', value: 'नमस्ते' }],
    page: 'p',
    submittedAt: 't',
    id: 'i',
  });
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-');
  assert.ok(bytes.length > 1000);
});
