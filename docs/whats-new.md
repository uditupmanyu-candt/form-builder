# Form Builder: what changed in Phases A–D

This page is a summary of the work. The details are in tools/form-builder/README.md (authors),
services/submit-service/README.md (the server) and docs/field-inventory.md (how we compare with
AEM Forms Core Components).

Branches: `feature/fb-phase-a-fields` → `-b-sources` → `-c-submit` → `-c5-service` →
`-d-verify`. Each branch is built on the one before it.

## What authors get

| Phase | New | Where |
|---|---|---|
| A | **Default fields** in + Add: Name (first + last), Email, Phone, Date of birth. Each has autofill and its own checks | + Add → Default fields |
| A | **Phone checked by country**: US, CA, GB, IN or international. Set per field (`Country`) or for the whole site (`default-country`) | form-text |
| A | **Pattern** (+ Pattern Message) on text fields; separate **Min / Max Value** messages | form-text |
| A | **Every form text can be reworded or translated** in the site settings' `messages` tab | settings sheet |
| B | **Option lists** from a sheet, an API or a **registered list** (`lists` tab). Requests are shared, with an optional cache and a fallback | dropdown, radio, checkboxes |
| B | **Cascading lists**: e.g. Country → State (`Request Params = store:country`) | dropdown, choice group |
| B | Sheets **longer than 1,000 rows** are read in full | options |
| B | **Lookup**: a type-ahead search that can also fill other fields (`Fill Map`) | form-lookup |
| B | Brand checks can be **asynchronous** (e.g. "is this email already used?") | brand.js |
| C | **Public forms** (`Requires Sign-in` = false) and a **robot check** (Turnstile or reCAPTCHA) | form row |
| C | **Real GET**; **form-urlencoded** and **multipart** bodies; extra **non-secret** request headers | form row |
| C | **Long text**, **hidden value**, **consent checkbox**, **file upload** | + Add → Fields |
| C5 | **Also send to**: email the answers (with a PDF; a copy to the visitor), add a row to a sheet in the site, call a webhook | form row → Also send to |
| D | The robot check sits on a wizard's **last step** only; a **wizard sample** that uses every phase | samples/wizard.json |

Samples (open them in the builder, or at `/test/form?form=…` on the test server):
- `samples/default-fields.json`
- `samples/lookup-cascading.json`
- `samples/public-contact.json`
- `samples/wizard.json`

## What stays the same

Every existing form renders and sends the same way. This was checked against `main` in Phase D.

**Rendering:** the 37 usta-coaching forms render identically in 111 renders, once two changes
are set aside:
- the field error is now linked to its field and announced to screen readers (Phase A, an
  accessibility fix);
- a hidden "options" note now sits next to each list field (Phase B).

Each form was rendered three ways: on the page, and in the builder preview as Signed out and as
Pro Plus.

**Sending:** the same 37 forms were each filled in and sent three ways: signed out, signed in,
and as a test persona. All 111 sends match exactly:
- the requests (address, method, headers, body);
- the sample API saves;
- the status messages.

17 of the forms actually sent something; the others stopped at the same point in both versions,
for example "Preview only".

**New columns are optional.** Blank means the old behaviour. A form without "Also send to"
never contacts the submit service.

## For developers

- **Block:** no build step, no runtime dependencies, native ES modules.
  - New modules: `messages.js`, `site-config.js`, `phone.js`, `options.js`, `validators.js`,
    `submit.js`, `captcha.js`, `checks.js` and `submit-service.js`.
  - New components: `form-lookup`, `form-consent`, `form-file` and `form-hidden`.
- **Shared rules:** `checks.js`, `conditions.js` and `include.js` are pure, so the browser and the
  submit service apply the same rules.
- **Server:** `services/submit-service/` is an Adobe App Builder action. Its only dependencies are
  pdf-lib and, optionally, nodemailer. Not deployed yet (see its README).
- **Tests** (dev only; Chromium through playwright-core, axe-core):

  | Command | What it runs |
  |---|---|
  | `npm test` | 55 unit tests |
  | `npm run test:service` | 22 service unit tests |
  | `npm run test:browser` | default fields, sources, submit, wizard, and preview × 12 personas |
  | `npm run test:service-e2e` | the block in a browser posting to the real service code |
  | `npm run a11y` | WCAG 2.1 AA check of the four samples |

## Not done, or open

- **The submit service is not deployed.** That needs an Adobe Developer Console project, an
  email provider and sender, and a sheet token for each site.
- **Not verified in Document Authoring by me.** My browser can't sign in to Adobe. Test there
  with `&ref=<branch, with dashes>`.
- **Open questions:**
  - Phase A: the age message wording; whether default fields start as required; mobile-only
    phones for India; Default Value (deferred).
  - Phase B: marking asynchronous checks up front; a label path for pre-filled lookups;
    limiting the cache to sheets.
  - Phase C: reCAPTCHA v3; whether an unticked consent box sends `false`.
  - C5: where to deploy; whether submission sheets stay unpublished; sign-in checks on the
    server.
- **C6 (not started):** only if you ask.
