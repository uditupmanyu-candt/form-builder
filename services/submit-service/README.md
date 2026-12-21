# Form Builder submit service

An Adobe App Builder (I/O Runtime) web action that does a form's **Also send to**. It can:

- email the answers to the team, with a PDF of the answers attached;
- send the visitor a copy;
- add a row to a sheet in the site's own content;
- forward the answers to a signed webhook.

The form block (`blocks/form-container/submit-service.js`) posts here when a form row has
`Email To`, `Sheet` or `Webhook`. Authors set these in the Form Builder under **Also send to**
(tools/form-builder/README.md).

No build step of our own: `aio app deploy` bundles the action. Node 22 on I/O Runtime.

## What one submission does

1. **Origin.** The request must come from one of the site origins in `SITES` (CORS). Other
   origins get `403`, and the action reads nothing for them.
2. **Request.** JSON `{ form, formId, page, data, captchaToken }`, or multipart: a `submission`
   part with that JSON plus one part per file, named after its field. At most 1 MB in all,
   which is I/O Runtime's limit for a web action request.
3. **Form.** The action reads the form as **published** on that site
   (`<formHost><form>.json`), with its sub-forms (same host only). Everything it does comes from
   there, **never from the request**. A visitor can't add recipients, sheets or webhooks.
4. **Robot check.** When the form has a `Captcha`, the action verifies the token with the secret
   key (Turnstile or reCAPTCHA siteverify). If that fails it answers `400` and sends nothing.
5. **Re-checks every answer** with the form's own rules. This is the same code as the block:
   `blocks/form-container/checks.js`, `conditions.js` and `include.js`.
   - A field hidden by its rule isn't checked.
   - A field whose rule reads visitor data (`visitor.…`) isn't required, because the server
     can't know who the visitor is.
   - A problem gets `400 { errors: { field: message } }`, and nothing is sent.
6. **Sends.** In order: the PDF, the email to the team, the copy to the visitor, the sheet row,
   then the webhook. Each one is tried even if an earlier one failed.
   - Everything worked: `200 { ok, id, done }`.
   - Something failed: `502 { id, done, failed }`. The block then tells the visitor their
     answers were received, with the reference `id`.

## Form row columns it reads

| Column | Meaning |
|---|---|
| `Email To` | Comma-separated team addresses. Only domains in `EMAIL_TO_DOMAINS` get the email, at most `MAX_RECIPIENTS` |
| `Email Subject` | May name fields: `Contact from {name}` (one line, at most 200 characters). Blank = `New submission: <title>` |
| `Email Reply-To Field` | The field whose address replies go to |
| `Email Copy To Field` | Sends the visitor a copy at the address in this field. **Only when the form has a robot check**; otherwise the copy is refused (`failed.copy`) |
| `Attach PDF` | `true`: a PDF of the answers is attached |
| `Sheet` | A sheet path in the site, e.g. `/forms/submissions/contact`. Columns: Submitted At, Reference, Page, then one per answer (nested answers with dots, lists joined, files as names) |
| `Webhook` | An `https://` address on a host in `WEBHOOK_HOSTS`. The JSON is signed: `X-Form-Signature: sha256=<HMAC-SHA256(body, WEBHOOK_SECRET)>` |
| `Captcha` | `turnstile` or `recaptcha`: verified with `TURNSTILE_SECRET` / `RECAPTCHA_SECRET` |

## Configuration (action inputs; secrets only here)

Copy `.env.example` to `.env` (never commit it). `aio app deploy` passes these values to the
action as inputs (`app.config.yaml`).

| Name | Meaning |
|---|---|
| `SITES` | JSON: per site, `origins` (the page origins allowed to send), `formHost` (where the published forms are read, the `.live` host), `sourceApi` and `sheetToken` (for sheets), `sheetAuth` (`token` or `Bearer`; default `token`), `defaultCountry` (phone checks) |
| `TURNSTILE_SECRET`, `RECAPTCHA_SECRET` | The robot checks' **secret** keys. The site keys are in the site settings |
| `EMAIL_PROVIDER` | `graph`, `sendgrid`, `smtp` or `log` (sends nothing; for development and tests) |
| `EMAIL_FROM` | The sender: the Microsoft 365 mailbox for Graph, a verified sender for SendGrid |
| `EMAIL_TO_DOMAINS` | Domains a form's `Email To` may use (blank = any; not recommended) |
| `MAX_RECIPIENTS` | At most this many team addresses (default 10) |
| `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET` | Microsoft Graph: an Entra ID app with the **Mail.Send** application permission (admin consent). Limit it to the sender mailbox with an application access policy |
| `SENDGRID_API_KEY` | SendGrid (Mail Send permission only) |
| `SMTP_URL` | `smtps://user:password@host:465`. Uses `nodemailer`, an optional dependency |
| `WEBHOOK_SECRET`, `WEBHOOK_HOSTS` | Signing secret, and the hosts a form's Webhook may call. Webhooks need both |

### Email is plug and play

Each provider is one file in `lib/email/` with `send(message, config, fetch)`. To add a provider:

1. Write the file.
2. Register it in `ADAPTERS` (`lib/email/index.js`).
3. Set `EMAIL_PROVIDER` to its name.

Every address is checked: no display names and no line breaks, so nothing can be injected into
the headers. HTML values are escaped.

### Sheets in the site's content

The row is written through the site's AEM source API (`sourceApi`, for example
`https://api.aem.live/<org>/sites/<site>/source`) with a technical token for that site
(`sheetToken`).

Each write reads the sheet, adds the row, writes the sheet and reads it back. If another
submission wrote at the same moment, it tries again (up to 4 times).

The sheet is a **source** document: authors see the rows in Document Authoring. Publish it only
if the answers may be public. By default, keep submission sheets unpublished.

## Deploy (needs an Adobe Developer Console project; not done yet)

```
npm install                      # in services/submit-service
aio login
aio app use <the console project's workspace .json, or pick it interactively>
cp .env.example .env             # fill the values
npm test                         # unit tests (fake network)
aio app deploy                   # → https://<namespace>.adobeioruntime.net/api/v1/web/form-builder/submit
```

Then put that address in the site settings as `submit-service`. Add a robot check (and its site
key) to every public form that uses the service.

## Tests

- `npm test` here, or `npm run test:service` from the repo root. Unit tests run against a fake
  network; nothing is sent.
- `npm run test:service-e2e` from the repo root. The real block in Chromium posts to this code,
  which the test server runs the way I/O Runtime runs a raw-http web action. It uses
  Cloudflare's Turnstile **test** secret (always passes), the log email adapter, a stand-in
  source API and a stand-in webhook.

## Security notes

- **No secret is ever in the browser or in a sheet.** Secrets live only in the action's inputs.
- **What it does comes from the published form only.** The request carries just the answers,
  the form's path (`/[a-z0-9/_-]` only, no `..`) and the robot token.
- **The site allow-list is enforced twice.** `SITES` origins apply to CORS and to every request.
  Sub-forms and the form itself are read from that site's `formHost` only.
- **Email domains are allow-listed.** A copy to the visitor needs a robot check, so the service
  can't be used to send mail anywhere.
- **Webhooks:** https only, hosts allow-listed, requests signed, 10 s timeout.
- **No rate limit of its own.** Rely on the robot check, and on I/O Runtime's limits for the
  namespace. Add an API gateway in front if a form is abused.
- **Not checked by the service: sign-in.** The service checks the robot token, not who is
  signed in.
- **Sheet values** are written as text, unchanged. If a sheet is exported to Excel, values that
  start with `=` are not neutralised.

## Not verified yet (needs a deployed action)

- **How I/O Runtime passes the raw body.** The action accepts both forms: base64 for multipart,
  and JSON either as text or as base64.
- **Which `Authorization` scheme the AEM source API wants for a technical token.** The default
  is `token <sheetToken>`; `sheetAuth: "Bearer"` switches to `Bearer`.
- **Bundling the shared block files.** `aio app deploy` uses webpack, which normally follows
  the relative imports of the shared block files, but this hasn't been tried yet.
- **Node's module-type warning.** Running the shared block files (`blocks/form-container/*.js`)
  under Node prints a warning, because the repo root `package.json` has no
  `"type": "module"`. The bundled action is not affected.
