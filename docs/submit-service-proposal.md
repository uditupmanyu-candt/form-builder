# Submit Service: proposal (for decision)

**Status:** decided: **option A (Adobe App Builder)**. Built on `feature/fb-phase-c5-service`
(C5): the service in `services/submit-service/` (this repo, a folder of its own), the block's
**Also send to** (`blocks/form-container/submit-service.js`) and the builder settings. Email is
plug and play (Microsoft Graph, SendGrid, SMTP, or log for tests), the sheet is the site's own
(AEM source API), the PDF is made inside the action (pdf-lib). How to configure and deploy it:
`services/submit-service/README.md`. The proposal below is kept as written.

## What we need

One configurable URL per site (or per form) that receives a submission and does the server-side
work the browser must never do:
- **re-validate** the answers, and **verify the robot check** (Turnstile / reCAPTCHA secret key);
- then run the form's **"Also send to"** actions: **Email** (to set addresses), **PDF** (a copy of
  the answers), **Sheet** (add a row), **Webhook** (forward to another system).

The client stays technology-neutral. Today it already sends JSON, form-urlencoded or multipart,
with headers, a captcha token and no secrets (Phase C).

## Options compared

Sources checked 2026-12-21. Anything not found in the vendor's documentation is marked
**unverified**.

| | **A. Adobe App Builder action** (Adobe I/O Runtime) | **B. AEM Forms Edge Delivery "Forms Submission Service"** | **C. Workfront Fusion / Power Automate** |
|---|---|---|---|
| What it is | Our own serverless function (Node.js) on Adobe's runtime, at a public HTTPS URL | Adobe-hosted endpoint `https://forms.adobe.com/adobe/forms/af/submit/{id}` | A low-code automation scenario / flow behind a webhook URL |
| Cost | App Builder licence or entitlement: **unverified** (Adobe's FAQ link has moved; ask the Adobe account team) | Not stated in the docs (**unverified**; appears included with AEM Forms) | **Fusion:** needs a Workfront licence plus a Fusion licence, charged per operation. **Power Automate:** whether the HTTP trigger is premium: **unverified** |
| Effort | **Highest:** we write and own the code (validation, captcha, email, PDF, sheet), deploy with the `aio` CLI, keep secrets as action params | **Lowest:** share the sheet with `forms@adobe.com` | **Medium:** build and maintain scenarios in a visual editor, one per form or a shared one |
| Email | Yes, through a mail API we choose (e.g. SendGrid, Microsoft Graph); no built-in mailer | **Yes** ("Send form data to specified email addresses") | Yes (built-in email modules) |
| PDF | Yes: a library in the action, or Adobe PDF Services API | Not in the service: **unverified** / not mentioned | Yes through modules (e.g. Adobe PDF Services, Word templates), depending on licence |
| Sheet | Yes: Graph API (Excel), Google Sheets API, or the AEM source API (the site's own sheets) | **Yes:** Google Sheets, Excel on OneDrive/SharePoint. The sheet must be laid out its way (an `incoming` sheet, column headers matching the field names) | Yes (Excel, Google Sheets, SharePoint modules) |
| Webhook | Yes (our code forwards) | Not mentioned (**unverified**) | Yes (that's what it is) |
| Files | Limited: web action request body **1 MB max**, **60 s** web-action timeout; bigger files need a separate upload to storage | Not mentioned (**unverified**; likely no) | Fusion webhooks accept query string, form data and JSON (multipart for files); size limits not stated |
| Captcha check | Yes, our code calls the provider's verify API with the secret key | Not mentioned (**unverified**) | Possible with an HTTP module (secret held in the scenario) |
| Fit with our block | Full: we define the contract | **Partial:** expects `{ "data": { … } }`, and the docs describe it for forms built with **Adobe's** form block. Whether our block may post to it, and how a form gets its `{id}`, is **unverified** (needs a pilot) | Full (any JSON / form post), but browser calls to it need CORS: **unverified** |
| Security | Strong: secrets server-side, our own checks, origin allow-list, rate limiting in our code | Adobe-managed; validation "at the service level"; no captcha mentioned | **Fusion:** URL is the secret (anyone with it can post). **Power Automate:** the open "Anyone" mode is legacy; authenticated modes need Entra ID tokens a public page can't hold, so a proxy is needed |
| Lock-in / ops | Adobe runtime, our code (portable Node.js) | Adobe service, its sheet layout | Vendor scenarios, per-operation cost |

## Recommendation (your decision)

- **Simple contact / lead forms, quickly:** **B**, *if* a pilot shows our block can post to it.
  It covers email and sheets with no code, but no PDF, files or captcha check.
- **What this project needs overall:** **A**. It's the only option that covers all four actions,
  verifies the captcha with its secret, re-validates server-side, and keeps one contract we
  control. Files over 1 MB need a direct-to-storage upload step.
- **C** suits teams that already run Fusion or Power Automate, as a target behind A's
  **Webhook** action rather than as the public endpoint itself.

## The client contract (whichever option)

```
POST {Submit Service URL}            (multipart when there are files, else JSON)
{
  "form":  "/forms/demos/contact-us",   the form sheet's path: the server reads its settings
  "page":  "https://…/contact",
  "data":  { … the answers … },
  "captchaToken": "…"                   when the form has a robot check
}
```

**Security rule:** the server reads the form's **"Also send to"** actions (recipients, sheet,
webhook) from the form's **published sheet** by its path. It never takes them from the request.
Otherwise anyone could edit the page and use the service to send email anywhere, or post to any
sheet. The builder writes the actions into the form sheet (new columns, e.g. `Also Send To`,
`Email To`, `Sheet`, `Webhook`), and the server allow-lists sites and forms.

## Next step after the decision (done in C5)

1. Option A agreed.
2. Client part: `Submit Service` (site setting `submit-service`, overridable per form), the
   builder's **Also send to** group, and the contract above (plus `formId`; files as
   multipart parts next to a `submission` JSON part).
3. Server part: `services/submit-service/` in this repo (by your choice), reviewed with the
   rest of C5. Not deployed: deploying needs an Adobe Developer Console project (see its README).
