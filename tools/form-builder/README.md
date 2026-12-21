# Form Builder

A visual editor for **form-container** workbooks, run as a Document Authoring app:

```
https://da.live/app/{org}/{site}/tools/form-builder        (add ?ref=<branch> to try a branch)
```

Outside Document Authoring (`/tools/form-builder.html` on a preview host or localhost) it runs
**read-only** against the site's published sheets, which is enough for development.

It works with classic Document Authoring sites (`admin.da.live`) and with AEM source API sites
(`api.aem.live`, content source type `sourcebus`). The site's configuration picks which one
(`da.js` → `contentBackend()`).

| File | What it does |
|---|---|
| `form-builder.js` | The app: outline, live preview, settings, dialogs |
| `model.js` | Workbook ⇄ outline tree; every edit mutates the workbook in place (no DOM) |
| `schema.js` | What each sheet column means to an author (settings panel groups) |
| `rules.js` | "Show when" rules: reading, writing, checking (no DOM) |
| `config.js` | The site's brands, presets and settings sheet (no DOM) |
| `da.js` | Reading / writing sheets, folder listing, previewing |
| `folder-picker.js` | The folder browser used by New form, Save here and Open |
| `preview.*` | The live preview frame (renders the real block) |
| `form-library.*` | The page editor's "Forms" library panel |

## Site settings: `/configs/form-builder.json`

One sheet per site, in content. Authors edit it like any other sheet. When it is missing the
builder uses its defaults (no brands, only the Blank starter, the default folder). Problems in the
sheet are shown to authors as a warning banner, never as an error: a typo can't lock anyone out.
This site's sheet, with every tab filled in, is a working example: open `/configs/form-builder` in
Document Authoring.

### `brands` tab

| ID | Label | Description | Default Folder |
|---|---|---|---|
| `usta` | USTA | USTA green and gold | `/forms/usta` |
| `net-generation` | Net Generation | Bright, rounded, playful | `/forms/net-generation` |

- **ID**: lowercase letters, digits and dashes. The brand's look and behaviour live in the code
  repo at `blocks/form-container/brands/<id>/` (see Brands and themes). A sheet can
  never point at CSS or JS somewhere else.
- **Default Folder**: where new forms for this brand go first.

### `presets` tab (what "Start from" offers)

| ID | Label | Description | Source | Brands | Order |
|---|---|---|---|---|---|
| `contact` | Contact | | `/udit/drafts/udit/presets/contact` | | 1 |
| `coach-signup` | Coach sign-up | Approved sign-up form | `/forms/presets/coach-signup` | `usta` | 4 |

- **Source**: the path of **a form sheet in content** (e.g. `/udit/drafts/udit/presets/usta-quiz`),
  or `starter:blank` for the empty form. Forms live in Document Authoring, never in the code.
- **Brands**: blank = every brand; otherwise a comma-separated list of brand IDs.
- **Order**: lowest first.
- Without a `presets` tab, only Blank is offered.
- **Save as preset** in the builder copies the open form into `presets-folder` and adds or
  updates its row here (after the author confirms).

### `settings` tab (`key` | `value`)

| key | value | Meaning |
|---|---|---|
| `default-brand` | `usta` | Brand for new forms (must be in the brands tab) |
| `default-folder` | `/forms` | Folder for new forms when the brand has none |
| `presets-folder` | `/forms/presets` | Where "Save as preset" saves copies |
| `allow-blank` | `true` / `false` | `false` hides the Blank starter |
| `profile-endpoint` | `https://…/v1/profile/lightweight` | Visitor profile API (https only) |
| `personas-sheet` | `/forms/sample-api/v1/profile/lightweight` | The sample users sheet behind **Preview as** (see personas) |
| `default-country` | `US` / `CA` / `GB` / `IN` / `INTL` | How `phone` fields are checked when their **Country** is blank (blank = `US`). Read by the form block on the site too |
| `dob-min-age` | `18` | **Min Age** of a new **Date of birth** field (+ Add → Default fields). Blank = 18 |
| `turnstile-site-key`, `recaptcha-site-key` | `0x4AAAA…` | The **public** site key of the robot check (Cloudflare Turnstile / Google reCAPTCHA v2). The secret key never goes here: it belongs on the server that receives the forms |
| `submit-service` | `https://….adobeioruntime.net/api/v1/web/form-builder/submit` | The submit service a form's **Also send to** uses (email, sheet row, webhook): https only. A form's own `Submit Service` wins. See `services/submit-service/README.md` |

### `lists` tab (optional: registered option lists)

Lists many forms share, kept in one place (like ACS Commons generic lists). A dropdown or a
radio / checkbox group with **Options come from: A registered list** picks one by ID.

| ID | Label | Source | URL | Items Path | Label Path | Value Path | Owner |
|---|---|---|---|---|---|---|---|
| `us-states` | US states | `sheet` | `/forms/lists/us-states.json` | | | | Forms team |
| `coach-types` | Coach types | `api` | `/v1/profile/coach-types` | | `label` | `code` | Membership |

- **Source**: `sheet` (a sheet on the site, or an https:// address) or `api` (a path after the
  form's **API base URL**, called with the visitor's sign-in; an https:// address is called
  without it). **Owner** is for people (who to ask); the form doesn't use it.
- The paths say where the items, labels and values are (blank = guessed, see "Option lists").
  A field's own paths win over the list's.
- The builder lists them in a **List** picker and warns about a list that isn't here, rows
  without an ID, and URLs that aren't a path or https://. Preview / publish the sheet after a change.

### `messages` tab (optional: rewording or translating the form's own texts)

Everything the form block shows by itself (not authored on a field): default error messages,
"Month / Day / Year", "Back / Next", "Saved", "Sign in"… One row per text to change, columns
`key` | `value`; leave out what you keep. A message authored on the field (**Required Message**,
**Constraint Message**, **Pattern Message** …) still wins. The block reads this tab itself, so
**preview / publish** the sheet after a change. Placeholders in braces are filled in.

| key | Default |
|---|---|
| `required` | This field is required |
| `select-required` | Please select an option (dropdown, radio, checkbox group) |
| `date-required` / `date-incomplete` | Please enter a date / Please choose a month, day and year |
| `date-future` | The date can't be in the future (date of birth) |
| `age-range` / `age-any` | Age must be between {min} and {max} / any |
| `name` | Please use letters, spaces, hyphens and apostrophes only |
| `email` / `phone` / `tel` | Please enter a valid email address / … phone number |
| `number` / `zip` / `url` | Please enter a number / a valid ZIP code / a valid URL (https://…) |
| `pattern` | Please match the requested format |
| `min-chars` / `max-chars` | Please enter at least {min} / no more than {max} characters |
| `min-value` / `max-value` | Please enter {min} or more / {max} or less |
| `date-months` | January, February, … December (12 names, comma-separated) |
| `date-month` / `date-day` / `date-year` | Month / Day / Year |
| `wizard-step` / `wizard-back` / `wizard-next` | Step / Back / Next |
| `wizard-counter` / `wizard-counter-short` | {step} {n} of {total} / {step} {n} / {total} |
| `button-submit` | Submit (a button with no title) |
| `saved` / `sent` / `save-failed` | Saved / Sent / Something went wrong. Please try again. |
| `sign-in-save` / `sign-in-send` / `sign-in-view` / `sign-in` | Sign in to save your changes. / … to send this. / … to view and update your details. / Sign in |
| `load-failed` | We couldn't load your details just now, … |
| `more-info` / `show-options` | More information about {label} / Show options for {label} |
| `popup-title` / `popup-close` | Form / Close {title} |
| `options-failed` / `options-failed-fallback` | We couldn't load the choices. Please try again later. / We couldn't load the latest choices, so a standard list is shown. |
| `checking` | Checking… (an asynchronous brand check is running) |
| `lookup-min` / `lookup-searching` / `lookup-results` / `lookup-result` / `lookup-none` / `lookup-failed` / `lookup-must-pick` | Type at least {min} characters to search / Searching… / {n} results. Use the up and down arrows to choose one. / 1 result. … / No results / We couldn't search just now. Please try again. / Please choose one of the results |
| `button-no-api` | This button has no API to send to yet. |
| `captcha-label` / `captcha-required` / `captcha-failed` / `captcha-preview` | Robot check / Please complete the check that you're not a robot. / The robot check couldn't load. … / A robot check ({provider}) appears here on the site. |
| `consent-required` | Please tick the box to continue |
| `file-required` / `file-too-big` / `file-type` / `file-too-many` | Please choose a file / {name} is larger than {max} MB / {name} isn't an accepted file type ({accept}) / Please choose no more than {max} files |
| `locked` | (locked) (after the label of a field locked once pre-filled) |
| `preview-sample` / `previewing-as` / `preview-not-sent` / `sample-kept` / `what-was-sent` / `popup-preview` … | Preview hosts, the sample API and the builder preview only |

The full list, with every default, is `DEFAULT_MESSAGES` in `blocks/form-container/messages.js`.
The builder warns about unknown keys and empty values.

### `personas` tab (optional: the "Preview as" list)

The test personas come from content only: the users sheet named by the `personas-sheet` setting
(here `/udit/drafts/udit/sample-api/v1/profile/lightweight`), then this tab, which adds personas,
changes them (same ID) or hides them (`Show` = `false`), with no code change:

| ID | Label | Signed In | Membership | Package | Safe Play | Age | Coach Type | School Partner | Show |
|---|---|---|---|---|---|---|---|---|---|
| `pro-plus-pending` | Pro Plus, Safe Play pending | true | ACTIVE | PRO_PLUS | NOTSTARTED | 42 | FT_PROF_COACH | | |
| `lapsed` | | | | | | | | | false |

Optional yes / no columns `PE Teacher`, `Invitations Received` and `Invitations Sent` set the
school values (`visitor.isPeTeacher`, `visitor.hasReceivedInvitations`, `visitor.hasSentInvitations`).

They are fake visitors, used only in the builder's preview and with `?as=<ID>` on preview hosts.
The settings sheet must be previewed for the list to change.

### `apis` tab (optional: what a button can trigger)

The APIs a form button can call on its own (builder: select the button → **Action** → *Triggers*):

| ID | Label | Method | Endpoint | API Base | Description |
|---|---|---|---|---|---|
| `feedback` | Send feedback | POST | `/v1/feedback` | `/udit/drafts/udit/sample-api` | |
| `account` | Save account settings | PUT | `/v1/profile/me/account` | | |

`Method` is GET, POST, PUT, PATCH or DELETE (blank = POST); `Endpoint` starts with `/`. **GET**
sends the answers as query parameters with no body (since December 2026: before, a GET was
sent with a body, which browsers refuse, so it never worked). DELETE is sent with a body. A blank
`API Base` uses the form's. Picking an API copies its method, endpoint and base into the button,
so the form keeps working if the tab changes later.


## One app for every site

Form Builder lives in its own repo (`uditupmanyu-candt/form-builder`) and works on any site of the
organisation, like AEM Scheduler:

- **Open it:** `https://da.live/app/uditupmanyu-candt/form-builder/tools/form-builder?site=coaching-usta`
  (`&ref=<branch>` tries a branch of the app; `&siteref=<branch>` previews content on a branch of
  the site, default `main`).
- **Site** (top left) lists the organisation's sites; switching reloads the app on that site. The
  last site is remembered per author.
- Forms, the site's settings sheet, test personas, sample API data and option lists are read from
  the chosen site, and saved there, with the author's own sign-in (`content.js`), so authors only
  reach sites they already have rights to. Code (the block, brands, Form Builder) comes from the app.
- **Preview:** the real form block from the app, with the chosen site's `styles/styles.css` and
  `fonts.css`, so forms look as on that site. (The site's web fonts need the site to allow
  cross-site font loading; otherwise the fallback fonts show.)
- **In the page editor:** a site's Library panel row `Forms` points at
  `https://main--form-builder--uditupmanyu-candt.aem.page/tools/form-library.html`; "Open in Form
  Builder" from there opens this app on that site.
- **Development:** start a dev server for this repo and one for the site, then open
  `http://localhost:<app port>/tools/form-builder.html?site=<name>&content=http://localhost:<site port>`
  (localhost only).

## Opening a form

**Open a form** (toolbar) opens a picker like the AEM asset picker: Recent and quick locations on the
left, folders and forms as cards (grid or list) with search, and the selected form's details on the
right (title, brand, fields, steps, sub-forms, visitor rules, where it saves, last changed).
Double-click or **Open**; **Open by path** works everywhere.

## Sample API: a replica of the USTA API, made of sheets (in Document Authoring)

Until the USTA APIs are connected, `/udit/drafts/udit/sample-api/` holds one sheet per endpoint, at
the endpoint's own path, with **one row per sample user** (`ID`, `Label`, then the response fields
in dot notation):

| Endpoint | Sheet (under `sample-api`) | Used by |
|---|---|---|
| `GET /v1/profile/lightweight` | `v1/profile/lightweight` | who the visitor is: **Preview as** lists these rows; `membership.status`, `membership.packageCode`, `safePlayStatus`, `dateOfBirth` drive `visitor.*` |
| `GET / PUT /v1/profile/me` | `v1/profile/me` | Edit Profile |
| `GET / PUT /v1/profile/me/account` | `v1/profile/me/account` | Settings |
| `GET / PUT /v1/profile/me/pii`, `/shipping-address`, `/business-info`, `/referral` | `v1/profile/me/...` | the Join steps |
| `GET /v1/profile/me/coaching` | `v1/profile/me/coaching` | Bring tennis to your school |
| `GET / POST /v1/school/me/team/program` | `v1/school/me/team/program` | Team registration |
| option lists | `v1/profile/coach-types`, `v1/profile/referral-sources`, `us-states`, `certifications`, `topics` | `Label` / `Value` rows (no `ID`) |

How a form uses it (`blocks/form-container/sample-api.js`):

- **API base URL** = `/udit/drafts/udit/sample-api` (a path on this site = the sample API) and the
  **real** endpoint, e.g. *Pre-fill from: API*, `GET /v1/profile/me`, *Saving*: `PUT /v1/profile/me`.
- Loading returns the row of the user previewed (**Preview as** / `?as=<ID>`). Signed out = 401, like
  the real API. Fields whose options come from the API read the option sheets.
- Saving keeps the sent data for that user and endpoint **in this browser only**, and the next load
  returns it merged in, so a form works end to end. Nothing is sent anywhere.
- Add a user: a row in `v1/profile/lightweight` plus a row (same ID) in the endpoint sheets.
- **To go live:** change the API base to the real API (`https://services.ustacoaching.com`).

`users` (an earlier, flatter sample sheet) is only used by the *Coach profile (sample API)* demo.

## Account forms (`/udit/drafts/udit/form`)

Every form of the ustacoaching.com account area, rebuilt with Form Builder: sheets in
`/udit/drafts/udit/form/sheets/<id>`, one page per form in `/udit/drafts/udit/form/<id>`, index at
the folder. New: Add / Edit PE class registration, Edit team registration, School partner
registration, Schools journey → Choose your provider type (pop-up), Upgrade (packages → promo code →
order summary; no payment). Copied as they were: Settings, Edit Profile, Add team registration,
Join, Onboarding, Quiz. All load and save through the sample API (`?as=<user>`).

The new sheets were converted once from the earlier migration's single-sheet forms (fieldsets →
sections, `Visible Expression` → visitor rules, search boxes → lists from the sample API, "Save
School and Continue" → a button with its own action). They are ordinary sheets now: edit them in
Form Builder. Not in this copy: address verification, type-ahead search (a
list instead), the terms pop-up (the terms are shown in the section), payment.


A form can have several buttons, each doing something different. Select a button → **Action**:

| Setting | Column (form-button tab) | Meaning |
|---|---|---|
| Triggers | `Action API` | blank = the form's own save (its Saving settings, as before); an ID from the `apis` tab; `custom` = another endpoint |
| Method / Endpoint / API base URL | `Action Method`, `Action Endpoint`, `Action API Base` | filled in from the apis tab; blank base = the form's API Base |
| Sends | `Action Sends` | blank = the whole form; `section` = only the fields in the button's section; `fields` = only the fields picked below |
| Fields it sends | `Action Fields` | data names, comma-separated (a checklist in the builder) |
| Clear what it sent afterwards | `Clear After Action` | true / blank |

Each button checks only the fields it sends, so a visitor can send feedback without filling in
the rest. Fields a button sends on its own are left out of the form's main save. A button with an
action is always enabled; visitor values are never sent. **Enter** in a field uses the button of
that field's section (or a parent section's), else the form's own save button, not just the first
button on the form. Only a button with an action sends to its own endpoint: it uses the form's API
Base, sign-in, Error Map and brand hooks, but not the form's Send back, Submit Data Path / Name,
Additional Payload Mapping, Redirect, Next Form Page, Refresh or Clear Form settings, which belong
to the form's own save. The builder flags a missing endpoint, an
API ID that isn't in the apis tab, and picked fields the form doesn't have. Demo:
`/udit/drafts/udit/presets/usta-feedback-and-submit` (page `form-demos/usta-feedback-and-submit`).

## Fields and their checks

**+ Add** lists fields in three groups:
- **Default fields:** common fields with their checks and browser autofill already set.
- **Fields:** the other field types.
- **Layout:** section, wizard, step, sub-form.

| Default field | What it adds |
|---|---|
| **Name (first + last)** | Two text fields side by side: **First name** (`firstName`, autofill `given-name`) and **Last name** (`lastName`, `family-name`), Format **Name**, spaces trimmed |
| **Email** | Text field, Format **Email**, autofill `email` |
| **Phone** | Text field, Format **Phone (checked for its country)**, autofill `tel` |
| **Date of birth** | Date field (`dateOfBirth`), autofill `bday`, the last 100 years up to this year, **Age check** on with **Youngest age** = the `dob-min-age` setting (18) |

A text field's **Format** (`Constraint` column) and its built-in check:

| Format | Check |
|---|---|
| Text, Password | none |
| **Name** (`name`) | Letters (any language), spaces, hyphens and apostrophes, with at least one letter: *Mary-Jane*, *O'Brien*, *José Luis* pass; *R2D2*, *---* don't |
| Email | something@something.xx, no spaces |
| **Phone** (`phone`) | Checked for its **Country** (`Country` column; blank = the site's `default-country`; blank = US), ignoring spaces, dashes, dots and brackets. **US / CA:** 10 digits, area code not starting with 0 or 1, optional leading 1 / +1. **GB:** 10 digits after the trunk 0 or +44. **IN:** 10 digits starting 6–9 (mobile), optional 0 / +91. **INTL** (or any other country code): + and 7–15 digits |
| Phone (any format) (`tel`) | + and 10 or more digits, spaces, ( ) . - |
| Number | a number; **Lowest / Highest number** with their own messages |
| US ZIP code, Web address | 12345 or 12345-6789; https://… |

**Behaviour change (December 2026):** `phone` used to be the same loose check as `tel`, so it
accepted `----------`. Every existing `phone` field now uses its country's rule, US when nothing
is set, so a number that isn't 10 real US digits is refused. Use **Phone (any format)** where any
number should be accepted, or set the field's **Country** / the site's `default-country`.

**Must match** (`Pattern` + `Pattern Message` columns, any text field): a regular expression the
**whole** value must match, checked after the format. Example: `[A-Z]{2}\d{6}` for *AB123456*.
`/…/i` ignores upper / lower case. Leading `^` and trailing `$` are optional. An expression that
can't be read is ignored, so any value passes, and the builder shows a warning on the field. Values
over 1,000 characters fail a Pattern without being tried.

**Number range messages** (`Min Value Message`, `Max Value Message`): their own message for "too
low" and "too high". When blank, the **Constraint Message** is used, as before, then the default.

**Date of birth** (date field with **Age check** on): a date in the future is refused
(`date-future` message), then the age must be within **Youngest / Oldest age**. **Browser
autofill** = Date of birth (`Autocomplete` = `bday`) lets the browser fill all three parts.

Checks run on leaving a field and on Save, in this order, and the first that fails is shown:
required → format → must match → min / max characters → number range. A message on the field wins,
then the site's `messages` tab, then the default. The error is linked to its field for screen
readers (`aria-describedby`) and announced when it appears.

Sample: `samples/default-fields.json` (all four default fields, a Pattern field and a UK phone).

## Option lists (dropdown, radio buttons, checkboxes)

**Options come from** (`Source` column): **This list** (`static`, the Options cell), **A sheet**
(`datasource`: the `Datasource` cell, a sheet on the site), **The API** (`endpoint`:
`Reference Endpoint`, after the form's API base URL, with the visitor's sign-in) or **A registered
list** (`list`: the `List` cell, an ID of the lists tab). Radio buttons and checkboxes take sheets
and lists too since December 2026.

| Column | Builder setting | Meaning |
|---|---|---|
| `Request Method` | Method | `GET` (blank) or `POST`: the API only (sheets are always read) |
| `Request Params` | Ask for | `name = value` lines. **API:** sent as query parameters (GET) or a JSON body (POST). **Sheet** (and the sample API): only the rows whose column `name` equals the value are offered. Values as in "Extra values to send": `store:field` (another answer), `urlParam:x`, `date:`, or plain text |
| `Items Path` | Where the list is in the response | e.g. `results.items`; blank = the response, or its `data` / `items` / `options` |
| `Label Path` / `Value Path` | Label / Value of each item | e.g. `name` / `code`; blank = guessed (Label / Value, id / value, code / name, label / value) |
| `Cache Minutes` | Keep for | keep the response in the browser tab for so many minutes; blank = this page only |

- **Cascading lists:** a `store:field` value makes the list depend on that field. It waits
  (shows nothing but an empty choice) until that field is answered, reloads when it changes, and
  drops a choice that is no longer offered. Example: *State* with `Country = store:country` on
  a sheet with a `Country` column. Chains work (country → state → city); pre-filled answers are
  loaded parents first.
- **Requests are shared:** the same request is made once per page (a sheet once, however it is
  filtered); `Cache Minutes` also keeps it for the browser tab.
- **When a list can't be loaded**, the static **Options** are offered instead with a note
  (`options-failed-fallback` message), or, without Options, a note that the choices couldn't
  be loaded (`options-failed`). The note is announced and linked to the field. A sheet or API
  without an address quietly uses the Options (as before).
- **Long sheets:** Edge Delivery returns 1,000 rows per request; longer sheets are read page by
  page (up to 20,000 rows). Before December 2026 rows after the first 1,000 were cut off.

## Who can send a form, and how it is sent

**Who can send it** (`Requires Sign-in` on the form row): blank = **signed-in visitors only**, as
before. `false` = **anyone**:
- the form is sent without a sign-in (no `Authorization` header when nobody is signed in);
- no "please sign in" notice;
- on the sample API a signed-out visitor's save is kept as `anonymous`.

A signed-in visitor's token is still sent. The builder suggests a robot check for every public
form that saves.

**Robot check** (`Captcha`): `turnstile` (Cloudflare Turnstile) or `recaptcha` (Google
reCAPTCHA v2).
- It appears before the form's first button (in a wizard: above Back / Next, on the last step
  only, because a token expires after a few minutes), with the site key from the site settings
  (`turnstile-site-key` / `recaptcha-site-key`).
- Its token is sent with the answers as `captchaToken` (`Captcha Field` to rename it). Sending
  waits until the check is done (`captcha-required`). A check that can't load blocks sending
  (`captcha-failed`) rather than letting it through.
- **The server must verify the token with the secret key**: the browser can't
  (docs/submit-service-proposal.md).
- The builder preview shows a placeholder: real keys only work on the site's domain.
- The provider's script comes from its fixed address, never from a sheet.

**How it is sent** (Saving):

| Column | Builder setting | Meaning |
|---|---|---|
| `Submit HTTP method` | Method | POST (blank), PUT, PATCH, or **GET**: the answers as query parameters (`q=tennis&filter.kind=school&levels=1&levels=3`), no body |
| `Body Format` | Send as | blank = **JSON** (as before), `form` = form-urlencoded, `multipart` = multipart/form-data. Nested answers use dots (`contact.email`), a list repeats its key. A form with a **file upload** is always sent as multipart |
| `Request Headers` | Extra headers | one `Name: value` per line; the value may be `urlParam:x`, `store:field` … **Non-secret only:** `Authorization`, `Cookie`, `Content-Type`, `Host` … and any name with *token, secret, password, key, auth, session* or *credential* are refused, and the builder says so. Client code is public: secrets belong on the server |

Button actions use the same headers and body format. The sign-in token is only ever added by the
block (`Authorization: Bearer …`), never from a sheet.

## Also send to: email, a sheet, a webhook (the submit service)

A form can also (or only) send its answers by **email** (with a PDF of the answers), add a
**row to a sheet** in the site's own content, and call a **webhook**. That is done by the submit
service (`services/submit-service`, an Adobe App Builder action): the browser can't send email
or write to the site, and must never hold the keys to do it.

| Column (form row) | Builder setting (Also send to) | Meaning |
|---|---|---|
| `Email To` | Email the answers to | comma-separated addresses (the team). Only domains the service allows (`EMAIL_TO_DOMAINS`) get it |
| `Email Subject` | Email subject | may name fields in braces: `Contact from {name}`. Blank = `New submission: <form title>` |
| `Email Reply-To Field` | Replies go to | the field whose address replies go to (e.g. `email`) |
| `Email Copy To Field` | Send the visitor a copy at | also send the visitor a copy, to the address in this field. **Only on a form with a robot check** (so nobody can use the service to send mail to any address) |
| `Attach PDF` | Attach a PDF of the answers | `true`: the email(s) carry a PDF of the answers |
| `Sheet` | Add a row to the sheet | a sheet path in the site, e.g. `/forms/submissions/contact` (created on the first submission). Columns: Submitted At, Reference, Page, then one per answer; files as their names |
| `Webhook` | Forward to a webhook | an `https://` address on a host the service allows (`WEBHOOK_HOSTS`); the JSON is signed (`X-Form-Signature: sha256=…`) |
| `Submit Service` | Submit service address | the service's address; blank = the site setting `submit-service` |

How it works:
- **Any of `Email To`, `Sheet` or `Webhook`** makes the form use the service. A form with a
  `Data Submission Endpoint` saves to its API first, then the service (a failed save sends no
  email). Without an endpoint the service is the save.
- The service reads **what to do from the published form** (`<form>.json` on the site's .live
  host), never from the request: a visitor can't add recipients, sheets or webhooks. It re-checks
  every answer with the form's own rules (the same code as the block: `checks.js`, `conditions.js`,
  sub-forms included).
- With a **robot check**, its token goes to the service, which verifies it with the secret key
  (a token is good once, so the API doesn't get it).
- Files go to the service with the answers: **at most 1 MB per form in all** (Adobe I/O Runtime's
  limit). The builder warns when the file uploads' Max Size (× Max Files) add up to more.
- What the visitor sees (messages tab keys): `service-invalid` (the service refused an answer),
  `service-too-large`, `service-partial` (received, but e.g. the email couldn't be sent: the save
  counts as done, with a reference), `service-missing` (no service address), `save-failed`.
- **Nothing is sent from the builder preview or while previewing as a persona**
  (`service-preview` is added to the status).
- A button with its own action (Action API) doesn't use the service; only the form's save does.
- The service doesn't check sign-in: a "signed-in only" form that also sends email should still
  have a robot check if it matters who sends it.

The builder checks: no service address, an address that isn't https, a bad email address, a copy
without a robot check, a sheet that isn't a site path, a webhook that isn't https, files over 1 MB,
and (as for every public form) a public form without a robot check.

## More field types

| + Add | Tab | What it is |
|---|---|---|
| **Long text** | `form-text`, Format `textarea` | A `<textarea>` (`Rows`: visible lines, default 4), with every check a text field has (required, characters, Pattern …) |
| **Consent checkbox** | `form-consent` | One checkbox with a sentence (`Label`; `[text](url)` makes a link) and optional terms above it (`Description`). Sends `Value` when ticked (blank = `true`), `false` when not. Required = must be ticked (`consent-required`) |
| **File upload** | `form-file` | `Accept` (`.pdf, image/*`), `Max Size` (MB per file), `Multiple` + `Max Files`. Checked in the browser (`file-type`, `file-too-big`, `file-too-many`); **the server must check again**. Sent as multipart; not carried to a next form; the sample API shows name, size and type. GET can't send files (the builder flags it) |
| **Hidden value** | `form-hidden` | Sent with the form, not shown: `Value` is plain text, `urlParam:utm_source`, `date:` or `store:field`; pre-fill can replace it; a rule can leave it out. Not for secrets |

Sample: `samples/public-contact.json` (public, robot check, long text, two hidden values, consent,
optional file).

Sample of everything together: `samples/wizard.json`, "Coach sign-up". It is a public
three-step wizard with:
- default fields: name, email, phone and date of birth;
- a show-when rule;
- a cascading Country → State list;
- a school lookup;
- long text, a file, a hidden value and consent;
- the robot check on the last step;
- saving to the sample API.

**Columns the new field types share with the older ones.** These work the same way as on a text
field. A ✓ means the tab has the column.

| Column | Meaning | `form-lookup` | `form-consent` | `form-file` | `form-hidden` |
|---|---|---|---|---|---|
| `Required`, `Required Message` | Must be answered (ticked, a file chosen), and the message shown when it isn't | ✓ | ✓ | ✓ | |
| `Hide Label` | The label is read by screen readers only | ✓ | | ✓ | |
| `Input Placeholder` | Hint text in the empty field | ✓ | | | |
| `Help Message` | The ⓘ help next to the label | ✓ | | ✓ | |
| `Make read only`, `Lock if API not empty` | Read only (always, or once pre-filled) | ✓ | | | |
| `Conditions`, `Logical Operator`, `When hidden for visitor` | Show-when rule. A hidden field is not sent, and not checked by the submit service | ✓ | ✓ | ✓ | ✓ |
| `Validator` | A brand check (brand.js) | ✓ | ✓ | ✓ | |

## Lookup (type-ahead search)

**+ Add → Lookup (type-ahead search)** (`form-lookup` tab): a field that searches an API as the
visitor types and offers the results in a list, like an address or school search.

| Column | Builder setting | Meaning |
|---|---|---|
| `Endpoint` | API path | e.g. `/v1/schools/search`, after the form's API base URL (or an https:// address) |
| `Query Param` | Send the typed text as | default `q`: `…/search?q=lin` |
| `Request Params` | Also ask for | more `name = value` lines, as for option lists |
| `Min Chars` / `Debounce` / `Max Results` | Search after / Wait / Show at most | defaults 2 characters / 300 ms / 10 |
| `Results Path`, `Label Path`, `Value Path` | where the results, labels and values are | blank = the response or its `data` / `items` / `results`; Label / label / name; Value / value / id |
| `Must Pick From Results` | Only a picked result counts | typed text alone is refused (`lookup-must-pick`) |
| `Fill Map` | Picking a result also fills | `result path -> field` lines, e.g. `address.city -> city` |

Keyboard: ↓ / ↑ move through the results (↓ opens them), Enter picks, Escape closes (again:
clears), Tab leaves. It is an ARIA 1.2 combobox (`role=combobox`, `aria-autocomplete=list`,
`aria-expanded`, `aria-activedescendant`, a `listbox`), and a polite status line says
*Searching…*, how many results there are, or that there are none (`lookup-*` messages). On the
sample API the endpoint's sheet holds every row: results are the rows whose label contains the
typed text. The answer is the picked result's value.

Sample: `samples/lookup-cascading.json` (cascading Country → State, two registered lists, a
lookup with Fill Map).

## Layout mode (like AEM's layout mode)

Press **Layout** above the preview. For the device shown (Desktop, Tablet or Mobile):

- **Drag an item** to move it: a blue line shows where it goes (before / after another item), a
  dashed frame means *into* that section.
- **Drag its right edge** to make it narrower or wider, and **its left edge** to move it left or
  right (leave empty columns before it). Both snap to the section's grid.
- The toolbar under the preview bar does the same with buttons (↑ ↓ move, ← → move left / right,
  − + narrower / wider, Full width, Reset), for keyboard and precise changes. Undo works as usual.

Widths are the order tab's `Desktop Cols` / `Tablet Cols` / `Mobile Cols` (blank = the smaller
screen's). The empty columns before an item are the optional `Desktop Offset` / `Tablet Offset` /
`Mobile Offset` columns (0-11; blank = none, set per device), added to the order tab the first
time one is used. The settings panel shows both under **Width** ("space before"). The block clamps
both to the grid, so an item never reaches past its section. In Layout mode the form doesn't take
input: clicks pick items.

## Seeing what a form sends

With the sample API, a successful save shows a **What was sent (sample API)** box under the button
with the exact data sent (never for a real API). The demo `/udit/drafts/udit/form-demos/what-is-sent`
has one form per Load data / Saving setting: What is sent (fields / changed / everything loaded),
Create empty objects, Send only this part of the data, Wrap the data in, Extra values to send
(`static`, `urlParam`, `date`, `store`), Allow saving without changes.

## In the page or as a pop-up

The form's **Display** settings (form row columns):

| Setting | Column | Meaning |
|---|---|---|
| Show the form | `Open As` | blank = in the page (as before); `popup` = in a pop-up |
| Button that opens it | `Popup Button Label` | blank = the form's title; `-` = no button |
| Also opened by links to # | `Popup Link` | e.g. `usta-quiz`: any link to `#usta-quiz` opens it, and so does opening the page with that hash |
| Open when the page loads | `Open Automatically` | true / blank |

The pop-up is a modal dialog: the page behind is dimmed and inert, and Escape, × or a click
outside closes it, with focus going back to what opened it. It uses the brand's card, so the
"USTA Coaching wizard" look carries over. The builder preview shows it in place, marked as a
pop-up. **Don't use** `join`, `quiz`, `onboarding` or `schoolProviderType` (or `join-…` and so on) as
the link name: the site's own pop-ups already answer those links (`scripts/wizard-links.js`). The
builder flags them.

## Demo forms and pages (in Document Authoring)

The demo forms are sheets in the site's content, `/udit/drafts/udit/presets/<id>` (USTA quiz,
onboarding, join, Coach profile (sample API), wizard, member-only, contact, registration, survey),
each shown by a page in `/udit/drafts/udit/form-demos/` (index at the folder). They are ordinary
content: edit them in Document Authoring, preview them like any page.

## Brands and themes

A **brand** is a company or site (USTA, …); a **theme** is one style of that brand (USTA →
`usta-normal`, `usta-wizard`). A theme is a look (CSS) and, optionally, behaviour (JS).

**Choosing:** above the preview, next to **Layout**, pick **Brand** and **Theme**. The preview
restyles at once; Save writes the form row's `Brand` and `Theme` cells (every form in the sheet
shares them). A form with no brand, or a brand the organisation doesn't have, gets the org's
default brand.

### Where brands and themes are defined: the org sheet

Brands and themes are **not in code**. They are defined once for the whole organisation in the
**org sheet**: `/configs/form-builder-org` in the content of this app's own site
(`form-builder`), edited in Document Authoring like any sheet. Each site's own Form Builder sheet
(`/configs/form-builder`,
brands tab) only picks which of the org's brands its authors see (blank tab = all; the default
brand is always offered).

| Tab | Columns |
|---|---|
| `brands` | **ID**, **Label**, Description, **Repo** (`uditupmanyu-candt/<repo>`), Ref (branch, blank = main), CSS, JS (files shared by every theme, paths from the repo root), Old IDs (older Brand values meaning this brand) |
| `themes` | **Brand**, **ID**, **Label**, Description, CSS, JS (the theme's own files, loaded after the brand's), Old IDs (older Brand values meaning this brand + theme). The first theme of a brand is its default. |
| `settings` | `default-brand` = the brand of a form with none |

Today both brands keep their files in this repo:

| Brand | Repo | CSS / JS | Themes |
|---|---|---|---|
| `default` (Old IDs `net-generation`) | `uditupmanyu-candt/form-builder` | `blocks/form-container/brands/default/brand.css`, `brand.js` (checks `usta-number`, `not-in-past`) | `default` |
| `usta` | `uditupmanyu-candt/form-builder` | `blocks/form-container/brands/usta/brand.css` | `usta-normal`; `usta-wizard` (`…/usta/themes/usta-wizard/usta-wizard.css`, Old IDs `usta-wizard`) |

**What the code still decides** (on purpose, `blocks/form-container/brands/brands.js`): where the
org sheet is (`ORG_SETTINGS`), and that files only ever load from repos of this organisation
(`ORG`), served by Edge Delivery: `https://<Ref>--<repo>--uditupmanyu-candt.aem.live/<path>`
(`.aem.page` on preview pages). A file of this site's own repo loads from the page's own code (so
a branch preview uses its branch's files). A brand's JS runs on every page that uses it: keep
editing the org sheet, and pushing to brand repos, to trusted people. On `localhost` the org
sheet is read from the local copy `/configs/form-builder-org.json`.

### Adding a theme or a brand

- **New theme:** push its CSS (and optional JS) to the brand's repo, styled on
  `.form-container.fc-theme-<theme>`, then add a row to the org sheet's `themes` tab and preview
  (and publish) the sheet. No change in this repo.
- **New brand in its own repo:** create the repo in the organisation, connect it to Edge Delivery
  (AEM Code Sync), push its `brand.css` (tokens on `.form-container.fc-brand-<brand>`) and themes,
  then add a `brands` row (Repo = `uditupmanyu-candt/<repo>`) and its `themes` rows. If the brand
  has JS, its site must allow the other sites to load scripts from it (see below).
- **Tokens**: the full list, with defaults and a template to copy, is in
  [DESIGN-TOKENS.md](../../DESIGN-TOKENS.md). In short, a brand or theme sets (from `form-container.css`): colours, `--fc-radius`,
  `--button-border-radius`, `--fc-control-height`, `--fc-control-padding`, `--fc-font-family`,
  and the card frame (`--fc-block-bg`, `--fc-block-padding`, `--fc-block-radius`). Use the project
  breakpoints (768 / 1024 / 1280, `min-width` only).
- **Hooks** (a brand's or theme's JS, default export, all optional): `onRender`, `validators`,
  `beforeSubmit`, `afterSubmit`, `onStep`, `visitorFromProfile`. A theme's hook wins over the
  brand's; validators are merged. A hook that throws is logged and skipped. **Brand checks:** a
  field's Brand check (`Validator` cell) names one of these validators: `(value, ctx) → ''` (fine)
  or a message. `ctx.field` is the field's data name and `ctx.values` the form's current answers,
  so a check can compare fields (*Confirm email* = `ctx.values.email`). A check may be
  **asynchronous** (return a Promise, e.g. ask a server): it runs once typing pauses (400 ms), at
  once on leaving the field, and is awaited on Save, a button's own action and a wizard's Next;
  meanwhile the field shows *Checking…* (`checking` message) and is `aria-busy`. An answer for a
  value that has since changed is ignored. Details: `blocks/form-container/validators.js`.

### One-time setup of the org sheet

1. Put the sheet at `/configs/form-builder-org` in this site's content (`form-builder`), with the
   `brands`, `themes` and `settings` tabs (start from the local copy
   `content/configs/form-builder-org.json`).
2. **Preview and publish** it: preview pages read its preview, live pages its live copy.
3. Let the other sites read it: this site's headers configuration sends
   `Access-Control-Allow-Origin: *` for `/configs/form-builder-org.json` and for
   `/blocks/form-container/brands/**` (brand JS; CSS loads without it). The same is needed on a
   brand repo's site for brands with JS. Form Builder itself runs on this site, so it reads the
   sheet without the header.

Until the sheet is published, forms on Edge Delivery show the block's own look and Form Builder
says the org sheet can't be read; locally everything works from the local copy.

## Visitor data

Rules can read the visitor's segment as `visitor.*` (for example `visitor.isMember`,
`visitor.age >= 18` or `not visitor.under18`). The builder lists them in the **Visitor** group of
"Show when", and **Preview as** shows the form as one of the test personas. The preview never
uses a real sign-in.

- The values come from `scripts/visitor/visitor.js`, a **copy** of the segment rules in
  `scripts/user-context.js`, which the `form` block, header and cards keep using unchanged. If
  the rules change in one, change them in the other too.
- **Leave out** (`When hidden for visitor` = `leave out`): for rules that read visitor values
  only, the part is left out of the page when the visitor doesn't match, so it is not drawn,
  prefilled, checked or sent.
- **Send back** (form setting): *only this form's fields* (the default for new forms), *changed
  fields only*, or *everything loaded* (blank, the behaviour of older forms).
- Visitor values are never sent: not as a field, not through any payload setting, not from a
  brand hook.
- With a test persona (preview hosts only, `?as=<id>` or the builder), no API is called, nothing
  is sent, and a "Previewing as …" badge shows.
