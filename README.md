# form-builder

The organisation's **Form Builder** and **form block**, one copy for every site of
`uditupmanyu-candt` (Edge Delivery Services + Document Authoring), the way AEM Scheduler is one app
for every site.

| Folder | What |
|---|---|
| `tools/form-builder.html`, `tools/form-builder/` | Form Builder: the visual editor for form sheets (Document Authoring app), its live preview and the page editor's **Forms** library panel (`tools/form-library.html`). Full guide: `tools/form-builder/README.md`. |
| `blocks/form-container/` | The core form block: fields, rules, wizard, pop-up, sub-forms, sample API, layout grid, and the brand / theme loader (`brands/brands.js`). |
| `blocks/form-container/brands/` | Brand files kept here for now (Default, USTA); they move to brand repos later. |
| `scripts/visitor/` | Who the visitor is (rules like `visitor.isMember`), test personas. |
| `scripts/aem.js` | Edge Delivery's library (unchanged copy, never edited). |

**Open it:** `https://da.live/app/uditupmanyu-candt/form-builder/tools/form-builder?site=<site>`
(the Site field at the top switches sites). It reads and saves the chosen site's forms with the
author's own sign-in.

## Sites get a copy of the form block, kept in step automatically

Edge Delivery loads a page's blocks from that site's own code, so every site that shows forms
has a copy of `blocks/form-container/` and `scripts/visitor/`. This repo is the only place they
are changed. The copies are never edited in the site repos.

- **The sites:** `.github/form-block-sites.json` (repo and branch). Add a row to connect a site.
  `coaching-usta` is left out on purpose: it keeps its own, older form block.
- **The sync:** when either folder changes on `main`, the *Sync form block to sites* workflow opens
  (or updates) one pull request per site, on its `form-builder-sync` branch, with an exact copy of
  both folders and `blocks/form-container/version.json` (which commit of this repo it is). A site
  gets the change when its pull request is merged. Until then its pages use the copy it has, while
  Form Builder's preview always shows this repo's latest block.
- **Run it by hand:** Actions → *Sync form block to sites* → Run workflow (all sites, or one repo).
  Do this the first time, and after adding a site.
- **Needs** the repository secret `FORM_SYNC_TOKEN`: a fine-grained token (or GitHub App) with
  *Contents* and *Pull requests* read and write on the site repos only.

**Styling forms for a brand:** [DESIGN-TOKENS.md](DESIGN-TOKENS.md) lists every design token with
its default and what it changes, with a brand.css / theme template to copy.

Brands and themes are defined in the organisation's **org sheet**
(`/configs/form-builder-org` in this site's own content, in Document Authoring), not in code.
Each site keeps its own Form Builder sheet (`/configs/form-builder`: presets, personas, APIs,
which brands its authors see).

History: moved from `uditupmanyu-candt/coaching-usta` on 2026-12-07 with the commits that touched
these files. The full original repo is backed up there as tags `backup/2026-12-07/<branch>`.

Development: `npm install`, `npm run lint`. Code style follows the Edge Delivery boilerplate
(no build step, native ES modules, Airbnb ESLint, Stylelint standard). Nothing below ships to
sites: the dev dependencies (`axe-core`, `playwright-core`) and `test/` are for checking only.

| Command | What it does |
|---|---|
| `npm test` | Unit tests of the field checks (Pattern, name, phone per country, messages): Node's test runner, no browser |
| `npm run test:browser` | Both browser tests below |
| `node test/default-fields.browser.mjs` | The default fields (`samples/default-fields.json`) in Chromium on the real block: valid and invalid input, messages, autofill, and the builder preview with **Preview as** |
| `npm run test:submit` | Sending: a public form (no sign-in), GET, form-urlencoded and multipart with a file, allowed and refused headers, long text, hidden values, consent, file checks, the robot check (Turnstile test key) |
| `npm run test:sources` | Option lists and lookups: cascading lists, registered lists, the lookup (keyboard, ARIA, Fill Map), a 2,500-row sheet, fallbacks, API requests with paths, asynchronous and cross-field brand checks |
| `npm run a11y [-- /sheet.json …]` | WCAG 2.1 A/AA check (axe-core) of forms as loaded, with errors showing, and as a test visitor |
| `npm run serve` | A local server: `http://localhost:3456/test/form?form=/samples/default-fields.json` shows any form sheet on a test page (`/configs/*` and `/forms/*` come from `test/fixtures/`, sheets paged like Edge Delivery; `/api/options` is a stand-in API) |

The browser checks need a Chromium for `playwright-core`: run `npx playwright-core install
chromium` once, or set `PLAYWRIGHT_BROWSERS_PATH` to an installed one.

Field types, columns and validations, compared with AEM Forms Core Components:
[docs/field-inventory.md](docs/field-inventory.md).
