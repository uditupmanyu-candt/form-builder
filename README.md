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

Brands and themes are defined in the organisation's **org sheet** (settings site
`forms-settings`, `/configs/form-builder`), not in code. Each site keeps its own Form Builder sheet
(`/configs/form-builder`: presets, personas, APIs, which brands its authors see).

History: moved from `uditupmanyu-candt/coaching-usta` on 2026-12-07 with the commits that touched
these files. The full original repo is backed up there as tags `backup/2026-12-07/<branch>`.

Development: `npm install`, `npm run lint`. Code style follows the Edge Delivery boilerplate
(no build step, native ES modules, Airbnb ESLint, Stylelint standard).
