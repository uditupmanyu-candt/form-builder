/* Test helpers: a sample published form, a fake site, and a fake network (no real calls). */

export const ORIGIN = 'https://main--site--org.aem.page';
export const SITE = {
  origins: [ORIGIN],
  formHost: 'https://main--site--org.aem.live',
  sourceApi: 'https://api.aem.live/org/sites/site/source',
  sheetToken: 'sheet-token',
  defaultCountry: 'US',
};

export const PARAMS = {
  SITES: JSON.stringify({ 'org/site': SITE }),
  TURNSTILE_SECRET: '1x0000000000000000000000000000000AA',
  EMAIL_PROVIDER: 'log',
  EMAIL_FROM: 'forms@example.com',
  EMAIL_TO_DOMAINS: 'example.com',
  WEBHOOK_SECRET: 'hook-secret',
  WEBHOOK_HOSTS: 'hooks.example.com',
};

const tab = (data) => ({
  total: data.length, offset: 0, limit: data.length, data,
});

/** A published contact form (the workbook the site serves as /forms/contact.json). */
export function contactForm(formRow = {}) {
  return {
    ':names': ['form-container', 'form-text', 'form-dropdown', 'form-file', 'form-hidden', 'order'],
    ':type': 'multi-sheet',
    'form-container': tab([{
      ID: 'contact',
      Title: 'Contact us',
      'Email To': 'team@example.com, someone@elsewhere.org',
      'Email Subject': 'Contact from {name}',
      'Email Reply-To Field': 'email',
      'Email Copy To Field': 'email',
      'Attach PDF': 'true',
      Sheet: '/forms/submissions/contact',
      Webhook: 'https://hooks.example.com/in',
      Captcha: 'turnstile',
      ...formRow,
    }, {
      ID: 'members', Parent: 'contact', Conditions: 'visitor.isMember',
    }]),
    'form-text': tab([
      {
        ID: 'name', Name: 'name', Label: 'Your name', Required: 'true', Constraint: 'name',
      },
      {
        ID: 'email', Name: 'email', Label: 'Email', Required: 'true', Constraint: 'email',
      },
      {
        ID: 'other', Name: 'other', Label: 'Tell us more', Required: 'true', Conditions: 'topic = other',
      },
      {
        ID: 'code', Name: 'code', Label: 'Member code', Required: 'true',
      },
    ]),
    'form-dropdown': tab([{
      ID: 'topic', Name: 'topic', Label: 'Topic', Required: 'true',
    }]),
    'form-file': tab([{
      ID: 'cv', Name: 'cv', Label: 'CV', Accept: '.pdf', 'Max Size': '1',
    }]),
    'form-hidden': tab([{ ID: 'src', Name: 'source', Label: 'Source' }]),
    order: tab([
      { Container: 'contact', Component: 'form-text', ID: 'name' },
      { Container: 'contact', Component: 'form-text', ID: 'email' },
      { Container: 'contact', Component: 'form-dropdown', ID: 'topic' },
      { Container: 'contact', Component: 'form-text', ID: 'other' },
      { Container: 'members', Component: 'form-text', ID: 'code' },
      { Container: 'contact', Component: 'form-file', ID: 'cv' },
      { Container: 'contact', Component: 'form-hidden', ID: 'src' },
    ]),
  };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json' },
});

/**
 * A fake network: the published form, the robot check, the source API (a sheet kept in
 * memory) and the webhook. `calls` records every request.
 */
export function fakeNet({
  form = contactForm(), pages = {}, captchaOk = true, hookStatus = 200,
} = {}) {
  const calls = [];
  const sheets = new Map();
  const impl = async (url, init = {}) => {
    const u = String(url);
    const method = (init.method || 'GET').toUpperCase();
    const body = init.body instanceof URLSearchParams ? init.body.toString() : init.body;
    calls.push({
      url: u, method, headers: init.headers || {}, body,
    });
    if (u === `${SITE.formHost}/forms/contact.json`) return json(form);
    if (pages[u]) return json(pages[u]);
    if (u.startsWith(SITE.formHost)) return json({}, 404);
    if (u.includes('siteverify')) {
      return json(captchaOk ? { success: true } : { success: false, 'error-codes': ['invalid-input-response'] });
    }
    if (u.startsWith(SITE.sourceApi)) {
      if (method === 'POST') {
        sheets.set(u, JSON.parse(body));
        return json({}, 201);
      }
      return sheets.has(u) ? json(sheets.get(u)) : json({}, 404);
    }
    if (u.startsWith('https://hooks.example.com/')) return json({ ok: true }, hookStatus);
    return json({ message: 'unexpected call' }, 599);
  };
  return { fetch: impl, calls, sheets };
}

/** A JSON submission as the web action receives it (raw-http). */
export function jsonRequest(submission, { origin = ORIGIN, method = 'post' } = {}) {
  return {
    ...PARAMS,
    __ow_method: method,
    __ow_headers: { origin, 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9, 10.0.0.1' },
    __ow_body: Buffer.from(JSON.stringify(submission)).toString('base64'),
  };
}

/** A multipart submission (files), base64 as I/O Runtime passes binary bodies. */
export async function multipartRequest(submission, files, { origin = ORIGIN } = {}) {
  const fd = new FormData();
  fd.append('submission', JSON.stringify(submission));
  files.forEach(({
    field, name, type, content,
  }) => fd.append(field, new Blob([content], { type }), name));
  const req = new Request('http://local/', { method: 'POST', body: fd });
  const buf = Buffer.from(await req.arrayBuffer());
  return {
    ...PARAMS,
    __ow_method: 'post',
    __ow_headers: { origin, 'content-type': req.headers.get('content-type') },
    __ow_body: buf.toString('base64'),
  };
}

export const GOOD = {
  form: '/forms/contact',
  formId: 'contact',
  page: 'https://main--site--org.aem.page/contact',
  captchaToken: 'XXXX.DUMMY.TOKEN.XXXX',
  data: {
    name: 'Ada Lovelace', email: 'ada@example.com', topic: 'general', source: 'ad',
  },
};
