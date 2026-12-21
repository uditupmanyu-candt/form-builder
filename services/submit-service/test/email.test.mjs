/* The email adapters build the provider's request (fake network: nothing is sent). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emailAdapter } from '../lib/email/index.js';
import { loadConfig } from '../lib/config.js';

const MESSAGE = {
  from: 'forms@example.com',
  to: ['team@example.com'],
  replyTo: 'ada@example.com',
  subject: 'Contact',
  text: 'Hi',
  html: '<p>Hi</p>',
  attachments: [{ filename: 'a.pdf', contentType: 'application/pdf', content: new Uint8Array([37, 80, 68, 70]) }],
};

const recorder = (answers) => {
  const calls = [];
  const impl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const [status, body] = answers(String(url));
    return new Response(JSON.stringify(body), { status });
  };
  return { impl, calls };
};

test('graph: app sign-in, then sendMail as the From mailbox with the attachment', async () => {
  const config = loadConfig({
    EMAIL_PROVIDER: 'graph', GRAPH_TENANT_ID: 't', GRAPH_CLIENT_ID: 'c', GRAPH_CLIENT_SECRET: 's',
  });
  const net = recorder((u) => (u.includes('login.microsoftonline.com') ? [200, { access_token: 'tok' }] : [202, {}]));
  await emailAdapter('graph').send(MESSAGE, config, net.impl);
  assert.equal(net.calls[0].url, 'https://login.microsoftonline.com/t/oauth2/v2.0/token');
  assert.equal(net.calls[1].url, 'https://graph.microsoft.com/v1.0/users/forms%40example.com/sendMail');
  assert.equal(net.calls[1].init.headers.Authorization, 'Bearer tok');
  const sent = JSON.parse(net.calls[1].init.body).message;
  assert.equal(sent.toRecipients[0].emailAddress.address, 'team@example.com');
  assert.equal(sent.replyTo[0].emailAddress.address, 'ada@example.com');
  assert.equal(sent.attachments[0].contentBytes, Buffer.from('%PDF').toString('base64'));
});

test('graph and sendgrid: clear errors when not configured or refused', async () => {
  await assert.rejects(emailAdapter('graph').send(MESSAGE, loadConfig({}), fetch), /GRAPH_TENANT_ID/);
  await assert.rejects(emailAdapter('sendgrid').send(MESSAGE, loadConfig({}), fetch), /SENDGRID_API_KEY/);
  await assert.rejects(emailAdapter('smtp').send(MESSAGE, loadConfig({}), fetch), /SMTP_URL/);
  const refused = recorder(() => [401, {}]);
  await assert.rejects(
    emailAdapter('sendgrid').send(MESSAGE, loadConfig({ SENDGRID_API_KEY: 'k' }), refused.impl),
    /SendGrid failed \(401\)/,
  );
});

test('sendgrid: one request with text, HTML, reply-to and the attachment', async () => {
  const net = recorder(() => [202, {}]);
  await emailAdapter('sendgrid').send(MESSAGE, loadConfig({ SENDGRID_API_KEY: 'k' }), net.impl);
  assert.equal(net.calls[0].url, 'https://api.sendgrid.com/v3/mail/send');
  assert.equal(net.calls[0].init.headers.Authorization, 'Bearer k');
  const body = JSON.parse(net.calls[0].init.body);
  assert.equal(body.reply_to.email, 'ada@example.com');
  assert.deepEqual(body.content.map((c) => c.type), ['text/plain', 'text/html']);
  assert.equal(body.attachments[0].content, Buffer.from('%PDF').toString('base64'));
});
