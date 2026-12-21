# Field inventory: form-container / Form Builder vs AEM Forms Core Components

Status of every field type, authored column and validation the `form-container` block and Form
Builder support today, compared with AEM Forms Adaptive Forms **Core Components**, with a
recommendation for each gap.

- **Built** = works today. **Partial** = some of it works (what's missing is said).
  **Missing** = not available.
- **Recommendation**: **build** (in a planned phase, named), **defer** (worth having, not now),
  **skip** (not needed for our sites, or covered differently).
- AEM Forms facts are from Adobe's Core Components documentation, checked on 2026-12-21 (pages
  last updated 2026-05-13): the
  [component list](https://experienceleague.adobe.com/en/docs/experience-manager-core-components/using/adaptive-forms/introduction)
  and the Text Box, Phone, Numeric Box, Date Picker, File Attachment, Panel, Switch and Terms and
  Conditions pages. Anything not confirmed there is marked **unverified**.
- Our facts are from `main` at `ee9959c` (`tools/form-builder/schema.js`,
  `blocks/form-container/components/*`, `blocks/form-container/form-container.js`).
- **Updated after Phase A** (branch `feature/fb-phase-a-fields`) **Phase B**
  (`feature/fb-phase-b-sources`) and **Phase C** (`feature/fb-phase-c-submit`): rows marked
  **(A)** / **(B)** / **(C)** changed status. Section 1 describes `main` before Phase A, with Phase A changes noted.

## 1. What we have today

### 1.1 Field types

| Type (sheet tab) | Builder "+ Add" entry | What it renders | Notes |
|---|---|---|---|
| `form-text` | Name (first + last), Email, Phone, Text, Number | `<input>`: type from **Constraint** | One component, 9 constraints after Phase A (below) |
| `form-dropdown` | Dropdown | `<select>` (single choice) | Options: static, datasource (sheet), endpoint (API) |
| `form-options` | Radio buttons, Checkboxes | Radio group / checkbox group (`<fieldset>`) | Options: static, endpoint. Optional collapse on mobile |
| `form-date` | Date, Date of birth (A) | Three `<select>`s: month, day, year | Year range, optional age check (refuses future dates since A), `bday` autofill (A). No calendar, no min/max date |
| `form-button` | Button | `<button>` submit / reset | Can have its **own action** (own API call) |
| `form-container` (row) | Section, Wizard (steps), Step | Form, section, wizard, step, pop-up | Nesting, grid layout per device, rules, load/save settings |
| `form-include` | Sub-form (reuse a form) | Another form, or one section of it | "Without Buttons" for wizards |
| `order` | (layout) | Position + width per device | Desktop / Tablet / Mobile Cols, optional offsets |

### 1.2 `form-text` constraints and their built-in checks

Checked in `components/form-text.js` (`CONSTRAINTS`, lines 17–26), run on blur and submit after
**Required**.

| Constraint | `<input type>` | Built-in check (regex) | Default message (hard-coded) | Author's message column |
|---|---|---|---|---|
| `text` | text | none | n/a | n/a |
| `email` | email | `/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/` | "Please enter a valid email address" | Constraint Message |
| `phone` | tel | `/^\+?[\d\s().-]{10,}$/` | "Please enter a valid phone number" | Constraint Message |
| `tel` | tel | `/^\+?[\d\s().-]{10,}$/` (same as phone) | "Please enter a valid phone number" | Constraint Message |
| `number` | number | `/^-?\d+(\.\d+)?$/` | "Please enter a number" | Constraint Message |
| `zipCodeUS` | text | `/^\d{5}(-\d{4})?$/` | "Please enter a valid ZIP code" | Constraint Message |
| `url` | url | `/^https?:\/\/\S+$/i` | "Please enter a valid URL (https://…)" | Constraint Message |
| `password` | password | none | n/a | n/a |

**Phase A:** new `name` constraint; `phone` is checked per **Country** (`phone.js`: US / CA, GB,
IN, INTL); new **Pattern** + **Pattern Message**; **Min / Max Value Message**; every default
message comes from `messages.js` and the site's `messages` tab.

Known problems (before Phase A; the first and last are fixed in A):
- **`phone` is not a 10-digit check.** It accepts any 10+ characters from digits, spaces,
  `( ) . -`, so `----------` and `(((((((((((` pass. `phone` and `tel` behave identically.
- **Email** accepts `a@b.cc` and rejects `a@b.c`, spaces and a second `@`. It allows characters
  such as `a!#@b.co`: fine for a client-side check (servers validate again).
- **Number Min / Max Value** fall back to **Constraint Message**, the same column as the "not a
  number" error, so one form can't give different messages for "not a number" and "too large".

### 1.3 All authored columns per type

Columns are those in `TYPES[...].columns` in `schema.js`. "Panel" = shown in the builder's
settings panel. Every column below is in the panel unless marked.

| Type | Columns |
|---|---|
| `form-text` (26) | ID · Constraint · Label · Name ("Saved as") · Hide Label · Transform Input (uppercase / lowercase / capitalize) · Trim input · Help Message · Input Placeholder · Description · Autocomplete · Constraint Message · Make read only · Lock if API not empty · Required · Required Message · Validator · Min chars · Max chars · Min chars message · Max chars message · Min Value · Max Value · Conditions · Logical Operator · When hidden for visitor |
| `form-dropdown` (18) | ID · Title · Name · Source (static / datasource / endpoint) · Datasource · Reference Endpoint · Options · Add empty option · Automatically set the first option if the response is null · Readonly · Required · Required Message · Validator · Help Message · Description · Conditions · Logical Operator · When hidden for visitor |
| `form-options` (16) | ID · Element name · API Element Name · Type (Radio Group / Checkbox Group) · Title · Description · Source (static / endpoint) · Reference Endpoint · Options · Required · Required Message · Validator · Collapsible on Mobile breakpoint · Conditions · Logical Operator · When hidden for visitor |
| `form-date` (22) | ID · Title · Name · Start Year (default 1900) · End Year (default this year) · Month Label · Day Label · Year Label · Readonly · Lock if API not empty · Required · Required Message · Validator · Help Message · Description · Age Verification · Min Age · Max Age · Age Verification Message · Conditions · Logical Operator · When hidden for visitor |
| `form-button` (17) | ID · Title · Name · Type (submit / reset) · Submit Title · Sticky · Action API · Action Method (POST / PUT / PATCH / DELETE) · Action Endpoint · Action API Base · Action Sends (all / section / fields) · Action Fields · Clear After Action · Analytics Link · Conditions · Logical Operator · When hidden for visitor |
| `form-include` (8) | ID · Source · Section · Title · Without Buttons · Conditions · Logical Operator · When hidden for visitor |
| `form-container` (52) | ID · Parent · Title · Title Level · Description · Conditions · Logical Operator · When hidden for visitor · Get data from · Populate HTTP method · Data Pre-population Endpoint · Submit HTTP method · Data Submission Endpoint · Redirect URL · Refresh Page After Submit · Clear Form After Submit · Post Body Map · Submit Data Path · Submit Data Name · Send back · Next Form Page · Carry Answers · Additional Payload Mapping · Init Array Elements · Submit Pristine Form · Error Map · Default Error Message · Prepopulated Map · API Base · Auth Token Key · Sign-in Message · Sign-in URL · Preview Data · Aria Label · Brand · Theme · Open As · Popup Button Label · Popup Link · Open Automatically · Display · Progress · Step Label · Back Label · Next Label · Step Error Message · Hide Next Until Answered · Remember Progress · Step Type · Desktop / Tablet / Mobile Grid Columns |
| `order` | Container · Component · ID · Desktop Cols · Tablet Cols · Mobile Cols (+ optional Desktop / Tablet / Mobile Offset) |

### 1.4 Every built-in validation and where its message comes from

"Hard-coded" = an English default in the code, used when the author's column is empty. These are
what A4 moves into one messages source.

| Check | Applies to | Author's message column | Hard-coded default (file) |
|---|---|---|---|
| Required (empty) | text | Required Message | "This field is required" (`form-text.js`) |
| Required | dropdown | Required Message | "Please select an option" (`form-dropdown.js`) |
| Required | radio / checkbox group | Required Message | "Please select an option" (`form-options.js`) |
| Required (nothing chosen) | date | Required Message | "Please enter a date" (`form-date.js`) |
| Date incomplete (1–2 of 3 parts) | date | Required Message | "Please choose a month, day and year" (`form-date.js`) |
| Constraint format | text (email, phone, tel, number, zipCodeUS, url) | Constraint Message | See 1.2 (`form-text.js`) |
| Min chars | text | Min chars message | "Please enter at least {min} characters" (`form-text.js`) |
| Max chars | text | Max chars message | "Please enter no more than {max} characters" (`form-text.js`) |
| Min Value | text (number) | Constraint Message *(shared)* | "Please enter {min} or more" (`form-text.js`) |
| Max Value | text (number) | Constraint Message *(shared)* | "Please enter {max} or less" (`form-text.js`) |
| Age between Min / Max Age | date (Age Verification on) | Age Verification Message | "Age must be between {min} and {max}" (`form-date.js`) |
| Brand check | text, dropdown, options, date | *(the function's return value)* | n/a: `brands/<id>/brand.js` `validators`, **synchronous**; a returned Promise isn't awaited (`form-container.js` ~380–394) |
| Wizard step has errors | wizard step | Step Error Message | none (nothing shown if empty) |
| Save failed | form | Default Error Message, Error Map | "Something went wrong. Please try again." (`form-container.js`) |
| Not signed in (save / button action) | form, button | Sign-in Message | "Sign in to save your changes." / "Sign in to send this." (`form-container.js`) |

Other hard-coded user-facing text (also for A4): "Month" / "Day" / "Year" (date labels),
"Step" / "Back" / "Next" (wizard), "{Step} n of m" (wizard counter), "Saved" / "Sent" (after
save), "Submit" (button), "Sign in", "Sign in to view and update your details.", "We couldn't …"
(load error), "Preview — sample data.", "Previewing as: … Nothing is sent.", "What was sent
(sample API)", "More information about {label}" (help icon), "Show options for {label}"
(collapsible options), "Close {title}", "Opens as a pop-up…".

### 1.5 Beyond AEM Forms (things we have that Core Components don't list)

Visitor rules (`visitor.isMember`, `visitor.age >= 18` …) with **leave out**; **Preview as** test
visitors; the **sample API** with "What was sent"; per-device grid layout with offsets and a drag
layout mode; buttons with their own API action and field subset; **Lock if API not empty**;
**Transform Input** / **Trim input**; chained forms (**Next Form Page**, **Carry Answers**);
pop-up display with `#link` opening; brands / themes from one org sheet.

## 2. AEM Forms Core Components vs us

| AEM Forms component / feature | AEM facts (Core Components docs) | Here | Status | Recommendation |
|---|---|---|---|---|
| **Text Box** | Name, Title, Placeholder, Default Value, Read-only, Autofill Attribute, "Allow Multiple Lines"; Validation: Required + message, Min / Max number of characters + messages, **Pattern** + message, Script Validation Message | `form-text` (Constraint text) + **Pattern** (A) | **Partial**: Pattern **built (A)**; no Default Value, no multi-line | Multi-line → textarea (C4). Default Value: **defer** (prefill covers most cases; open question) |
| **Email** | Listed component (email input) | `form-text` email | **Built** | Keep; confirm regex + message (A2) |
| **Phone** | Required, **Validation Pattern** (regex), Min / Max characters, messages, Autofill. No country-code setting documented | `form-text` phone (per **Country**) / tel (any format) + Pattern | **Built (A)**: US / CA, GB, IN, international | Keep. More countries on request |
| **Numeric Box** | Smallest / largest number, Exclude Minimum / Maximum Value, Number Type (integer / decimal), display format + locale, step, min / max / required / script messages | `form-text` number + Min / Max Value + Min / Max Value Message (A) | **Partial**: separate messages **built (A)**; no exclusive bounds, no integer type, no step, no locale format | **Defer** exclusive bounds, integer, step |
| **Date Picker** | Minimum / Maximum Date, Exclude min / max, Display + Edit Format, Default Date, Required, min / max / format / required messages | `form-date` (month / day / year selects), Start / End Year, Age Verification + Min / Max Age, Date of birth default (A) | **Partial**: Date of birth **built (A)**; no min/max date, no calendar, no formats, no default date | **Defer** min/max date + native date input option |
| **Drop-down List** | Listed component; multiple selection: **unverified** | `form-dropdown`: static, sheet, API (GET / POST, params, paths), registered list, cascading, cache (B) | **Built** (single choice); multi-select Missing | Keep. Multi-select: **defer** |
| **Radio Button** | Listed component | `form-options` Radio Group; sheet + list sources (B) | **Built** | Keep |
| **Checkbox Group** | Listed component | `form-options` Checkbox Group; sheet + list sources (B) | **Built**; no min/max number of ticks | Min/max ticks: **defer** |
| **Checkbox** (single) | Listed component | `form-consent` (C) | **Built (C)** (as a consent / agreement box) | Keep |
| **Switch** | Boolean ON / OFF: On / Off Display Text, On / Off Data Value | none | **Missing** | **Defer** (single checkbox with a switch style later) |
| **Terms and Conditions** | Composite: text + consent checkbox ("Show Approval Option") + optional links; "Show as a pop-up" | `form-consent`: terms text (Description) + sentence with links + box (C) | **Built (C)**; no "show as a pop-up" | Pop-up terms: **defer** |
| **File Attachment** | Maximum file size (MB), Allowed file types, Allow multiple attachments, Drag Drop Text, Required, messages | `form-file`: Accept, Max Size, Multiple, Max Files, multipart (C) | **Built (C)**; no drag-and-drop text | Receiving server: your API, or the submit service (C5, 1 MB in all). Drag and drop: **defer** |
| **Text** (static text) | Listed component | Section **Description** (markdown: paragraphs, links, bold) | **Partial**: no standalone text item between fields | **Defer** (a Description on a section covers it) |
| **Image** | Listed component | none | **Missing** | **Skip** (page content handles images) |
| **Form Title** | Listed component | Form row **Title** + Title Level | **Built** | Keep |
| **Header / Footer** | Listed components | the site's own header / footer | n/a | **Skip** |
| **Container** (form container) | Listed component | `form-container` form row | **Built** | Keep |
| **Panel** | "Make panel repeatable", Minimum / Maximum repetitions; Simple / Responsive Grid layout | Sections (nested `form-container` rows), 12-column grid per device | **Built** (panels); **Missing** repeatable | Repeatable: **defer** (C6, only if asked) |
| **Accordion** | Listed component | none (Collapsible on Mobile for option groups only) | **Missing** | **Defer** (C6) |
| **Horizontal / Vertical Tabs** | Listed components | none | **Missing** | **Defer** (C6) |
| **Wizard** | Listed component | `Display` = wizard: Progress (counter / dots / bar / counter-dots), Back / Next labels, step errors, result steps, Remember Progress | **Built** | Keep |
| **Adaptive Form Fragment** | Listed component | `form-include` (whole form or one section) | **Built** | Keep |
| **Button / Submit Button / Reset Button** | Listed components | `form-button` submit / reset, own actions; GET, headers, JSON / form / multipart (C) | **Built** | Keep |
| **CAPTCHA (reCAPTCHA)**, **hCaptcha** | Listed components | Captcha: Turnstile or reCAPTCHA v2, token sent for the server to verify (C) | **Built (C)**; verified by the submit service (C5) when the form uses it; hCaptcha not offered | Your own API must verify the token itself |
| **Scribble Signature** | Listed component | none | **Missing** | **Skip** for now (no current use) |
| **Hidden field** | Not in the 30 Core Components listed; a hidden field elsewhere in AEM Forms: **unverified** | `form-hidden` (C) | **Built (C)** | Keep |
| **Textarea** | Text Box "Allow Multiple Lines" | `form-text` Format `textarea` + Rows (C) | **Built (C)** | Keep |
| **Validation: Required** | All input components | Required + Required Message on every field type; defaults from the `messages` tab (A) | **Built** | Keep |
| **Validation: Pattern / regex** | Text Box **Pattern**, Phone **Validation Pattern** | form-text **Pattern** + **Pattern Message** (A) | **Built (A)** | Keep |
| **Validation: Min / Max characters** | Text Box, Phone | form-text Min / Max chars + messages | **Built** | Keep |
| **Validation: Min / Max value** | Numeric Box (+ exclude min / max) | form-text number Min / Max Value | **Partial** (no exclusive, shared message) | See Numeric Box |
| **Validation: Min / Max date** | Date Picker (+ exclude) | form-date Start / End Year, Age Verification | **Partial** | See Date Picker |
| **Validation: custom function / script** | "Script Validation Message" on components; rule-editor custom functions: **unverified** in detail | Brand **Validator** from `brand.js`: synchronous or asynchronous (debounced, awaited on save), with the form's current answers (B) | **Built (B)** | Keep |
| **Type-ahead lookup** | Not among the 30 Core Components listed (**unverified** elsewhere in AEM Forms) | `form-lookup`: ARIA 1.2 combobox, endpoint search, must pick, Fill Map (B) | **Built (B)** | Keep |
| **Autofill attribute** | Text Box, Phone | Autocomplete column (text, and `bday` on date since A); default fields set it (A) | **Built** | Keep |
| **Default Value** | Text Box, Phone, Date Picker (Default Date) | none (prefill / Preview Data only) | **Missing** | **Defer** (open question) |
| **Short description / Help text** | Help Content tab | Description, Help Message (info icon) | **Built** | Keep |
| **Text for screen readers** | Accessibility tab | Aria Label (form row only); labels / errors wired with `aria-describedby` | **Partial** | **Defer** per-field override |
| **Hide / Disable component** | Basic tab | Conditions (+ leave out), Make read only / Readonly | **Built** (hide), **Partial** (disable = read only) | Keep |

## 3. Phases A–D: done

Built on `feature/fb-phase-a-fields`: strict `phone` per country with `tel` unchanged; Name
(First + Last name pair) and Date of birth defaults with autofill and their own checks; the
`Pattern` + `Pattern Message` columns; one messages source for every text listed in 1.4
(`blocks/form-container/messages.js` + the site's `messages` tab), including separate Min /
Max Value messages and translatable month names; the default fields as a group in the + Add
panel; `samples/default-fields.json`. Details: tools/form-builder/README.md, "Fields and their
checks" and "messages tab".

Phase B (`feature/fb-phase-b-sources`): option lists for dropdowns and radio / checkbox groups
from a sheet, an API (GET / POST, params, items / label / value paths) or a registered list (the
settings sheet's `lists` tab), shared requests with an optional cache, the static Options as
fallback with a note, cascading lists (`store:field` params), long sheets read past 1,000 rows,
asynchronous and cross-field brand checks, and the `form-lookup` type-ahead. Details:
tools/form-builder/README.md, "Option lists" and "Lookup".

Phase C (`feature/fb-phase-c-submit`): public forms (Requires Sign-in), a robot check
(Turnstile / reCAPTCHA), real GET, Request Headers (non-secret only), JSON / form / multipart
bodies, and the long text, hidden, consent and file upload fields.

C5 (`feature/fb-phase-c5-service`): **Also send to**, like AEM Forms' submit actions (Send
Email, Submit to spreadsheet, Submit to REST endpoint): email with an optional PDF of the
answers and a copy to the visitor, a row in a sheet of the site, and a signed webhook, done by
the submit service (`services/submit-service`, Adobe App Builder) that reads its actions from
the published form and re-checks every answer with the block's own rules. Details:
tools/form-builder/README.md, "Also send to", and services/submit-service/README.md.

Phase D (`feature/fb-phase-d-verify`): everything checked together.
- Lint, unit, browser and accessibility checks on the four samples (default fields,
  lookup + cascading, public, wizard).
- The builder preview checked as every test persona.
- Every existing site form compared with `main`, both how it renders and what it sends.
- One fix: a wizard's robot check now shows on its last step only.

Summary: docs/whats-new.md.
