# Design tokens: styling forms for your brand

Forms made with Form Builder are drawn by the `form-container` block. Every colour, size and
spacing the block uses comes from a **design token**: a CSS variable such as `--fc-accent`. To
give forms your brand's look you don't change the block. You write a small CSS file that sets
these tokens, and list it in the organisation's brand sheet.

- **Brand**: a company or site (e.g. USTA). Its `brand.css` applies to all its themes.
- **Theme**: one style of a brand (e.g. *USTA Coaching wizard*). Its CSS loads **after** the
  brand's and overrides some of it.
- **Org brand sheet**: the list of brands and themes and where their files are:
  `/configs/form-builder-org` in form-builder's content
  ([edit](https://da.live/edit#/uditupmanyu-candt/form-builder/configs/form-builder-org.json)).

## How a form gets its look

```
form-container.css (the defaults below)
   └─▶ brand.css   on  .form-container.fc-brand-<brand ID>
         └─▶ theme.css  on  .form-container.fc-theme-<theme ID>
```

The block adds both classes to every form: `fc-brand-<ID>` and `fc-theme-<ID>`, from the form's
**Brand** and **Theme** (pickers above Form Builder's preview). A form with no brand, or a brand
the org sheet doesn't have, gets the org's default brand.

## Quick start: copy this

**1. Your brand file**, e.g. `form-brands/acme/brand.css` in your brand's repo:

```css
/* Brand: Acme — shared by every Acme theme */
.form-container.fc-brand-acme {
  /* colours */
  --fc-bg: #fff;
  --fc-fg: #1a1a1a;
  --fc-muted: #4d4d4d;
  --fc-field-bg: #fff;
  --fc-field-border: #6b7280;
  --fc-option-bg: #eef4ff;
  --fc-accent: #0050b3;
  --fc-on-accent: #fff;
  --fc-focus: #0050b3;
  --fc-error: #b3261e;

  /* shape and size */
  --fc-radius: 8px;
  --fc-control-height: 48px;
  --fc-control-padding: 12px 16px;
  --fc-font-family: "Acme Sans", system-ui, sans-serif;

  /* buttons */
  --button-border-radius: 999px;
  --button-font-family: "Acme Sans", system-ui, sans-serif;
  --button-font-size: 16px;
  --button-padding: 12px 24px;

  /* the card around the form (leave out for no card) */
  --fc-block-bg: var(--fc-bg);
  --fc-block-padding: 24px;
  --fc-block-radius: 16px;
}

@media (width >= 768px) {
  .form-container.fc-brand-acme {
    --fc-block-padding: 32px;
  }
}
```

**2. Optional: a theme file**, e.g. `form-brands/acme/themes/acme-dark.css`. Set only what differs
from the brand:

```css
/* Theme: Acme dark (brand Acme) */
.form-container.fc-theme-acme-dark {
  --fc-bg: #111;
  --fc-fg: #f2f2f2;
  --fc-muted: #b3b3b3;
  --fc-field-bg: #1b1b1b;
  --fc-field-border: #8a8a8a;
  --fc-option-bg: #222;
  --fc-block-bg: #1b1b1b;
}
```

**3. Register it** in the org brand sheet, then **preview and publish** the sheet:

| Tab | Row |
|---|---|
| `brands` | ID `acme` · Label `Acme` · Repo `uditupmanyu-candt/<your repo>` · Ref *(blank = main)* · CSS `form-brands/acme/brand.css` · JS *(optional)* |
| `themes` | Brand `acme` · ID `acme-normal` · Label `Acme` *(no CSS: the brand alone; listed first, so it is the default)* |
| `themes` | Brand `acme` · ID `acme-dark` · Label `Acme dark` · CSS `form-brands/acme/themes/acme-dark.css` |

**4. Let the site's authors see it.** Add `acme` to the **brands** tab of the site's settings sheet
(`/configs/form-builder` in that site's content). An empty brands tab offers every brand.

**5. Use it.** In Form Builder pick **Brand → Acme** and **Theme → Acme dark** above the preview:
the preview restyles at once. **Save** stores the choice on the form.

## Where to put the files

- Any repo of the organisation (`uditupmanyu-candt/…`) connected to Edge Delivery (AEM Code
  Sync). The brand's **Repo** column says which. Files from other organisations are never loaded.
- In a **site repo** (e.g. the brand lives with its site), use your own folder such as
  `form-brands/`. **Never** put brand files inside `blocks/form-container/`: the form block sync
  replaces that folder on every update.
- Paths in the sheet are from the repo root, `.css` / `.js` only, no `..`.
- Pages of the same repo load the files from their own site. Other sites load them from
  `https://main--<repo>--uditupmanyu-candt.aem.live/<path>` (`.aem.page` on preview pages).
  **CSS** loads from anywhere. **JS** from another repo needs that repo's site to send
  `Access-Control-Allow-Origin` for those files. So do **fonts** your CSS loads with `url()`.

## All tokens

Defaults are the block's own (`blocks/form-container/form-container.css`). They follow the
site's dark look: `--background-color`, `--text-color`, `--usta-lime`, `--usta-dark-panel`
come from the site's `styles/styles.css` when it has them.

### Colours

| Token | Default | What it changes |
|---|---|---|
| `--fc-bg` | `var(--background-color, #000)` | Pop-up background and the sticky button bar. Not the page behind an in-page form: for that set the card (`--fc-block-bg`) |
| `--fc-fg` | `var(--text-color, #fff)` | Text: labels, titles, values, descriptions |
| `--fc-muted` | `#c4c4c4` | Secondary text: hints, descriptions, placeholders, date part labels |
| `--fc-field-bg` | `var(--background-color, #000)` | Inside of text fields and dropdowns (date parts included) |
| `--fc-field-border` | `#818a91` | Borders of text fields and dropdowns, the sticky button bar and the "What was sent" box |
| `--fc-option-bg` | `var(--usta-dark-panel, #2d2d2d)` | Checkbox / radio answer cards, help messages, notices, read-only dropdowns, the wizard progress track, the "What was sent" box |
| `--fc-accent` | `var(--usta-lime, #cfff05)` | Main colour: primary buttons, ticked options, progress bar and dots, focus ring (unless `--fc-focus`) |
| `--fc-on-accent` | `#000` | Text and icons **on** the accent colour (button label, tick) |
| `--fc-focus` | *(unset: uses `--fc-accent`)* | Keyboard focus outline. Set it when the accent isn't visible enough on your background |
| `--fc-error` | `#ff7a66` | Error messages and invalid field borders |

### Shape and size

| Token | Default | What it changes |
|---|---|---|
| `--fc-radius` | `4px` | Corners of fields, answer cards, pop-up |
| `--fc-control-height` | `52px` | Height of text fields, dropdowns and answer cards |
| `--fc-control-padding` | `12px 16px` | Space inside fields and answer cards |
| `--fc-font-family` | `inherit` (the site's font) | Font of the whole form (buttons have their own, below) |
| `--fc-gap` | `var(--gap-lg)` = `24px` | Space between rows of the form's grid |

### The card around the form

Unset by default: the form sits on the page with no card. Set all three for a card.

| Token | Default | What it changes |
|---|---|---|
| `--fc-block-bg` | *(unset: transparent; in a pop-up `--fc-bg`)* | Card background |
| `--fc-block-padding` | *(unset: 0; in a pop-up 24px)* | Space inside the card |
| `--fc-block-radius` | *(unset: 0; in a pop-up `--fc-radius`)* | Card corners |

### Buttons

| Token | Default | What it changes |
|---|---|---|
| `--button-font-family` | `"Graphik Semibold", …, sans-serif` | Button font |
| `--button-font-size` | `18px` | Button text size |
| `--button-font-weight` | `400` | Button text weight |
| `--button-letter-spacing` | `0` | Button letter spacing |
| `--button-padding` | `14px 22px` | Space inside buttons |
| `--button-border-radius` | `12px` | Button corners (`999px` = pill) |
| `--btn-shadow` | `transparent` | Shadow colour on hover |
| `--button-transition` | `transform …, box-shadow …` | Hover animation |

### Spacing scale and motion

Used throughout the block. Change them only to make a brand tighter or roomier overall.

| Token | Default |
|---|---|
| `--gap-xs` · `--gap-sm` · `--gap-md` · `--gap-lg` · `--gap-xl` · `--gap-2xl` | `4px` · `8px` · `16px` · `24px` · `32px` · `48px` |
| `--transition-fast` | `0.2s ease` |

### Don't set these

`--fc-grid-m`, `--fc-grid-t`, `--fc-grid-d`, `--fc-span-m`, `--fc-span-t`, `--fc-span-d` and
`--fc-progress` are set by the block itself (Layout mode widths, wizard progress). Setting them in
a brand breaks the layout.

## Going beyond tokens

When no token covers what you need, write normal CSS rules **under your brand or theme class**, so
they only touch your forms:

```css
.form-container.fc-brand-acme .fc-label { text-transform: uppercase; letter-spacing: 0.04em; }
.form-container.fc-brand-acme a { color: var(--fc-accent); }
```

Main classes of the block: `.fc-form`, `.fc-section`, `.fc-title`, `.fc-description`, `.fc-item`
(every field, section and button in the grid), `.fc-label`, `.fc-text`, `.fc-dropdown`,
`.fc-select-wrap`, `.fc-options`, `.fc-option`, `.fc-error`, `.fc-notice`, `.fc-info`,
`.fc-button`, `.fc-button-control`, `.fc-status`, `.fc-sent`; wizard: `.fc-wizard-step`,
`.fc-wizard-nav`, `.fc-wizard-back`, `.fc-wizard-next`, `.fc-wizard-counter`, `.fc-wizard-dots`,
`.fc-wizard-bar`; pop-up: `.fc-popup`, `.fc-popup-launch`, `.fc-popup-close`. A full example of
a theme that goes well beyond tokens is the USTA Coaching wizard theme (`usta-wizard.css`).

If many brands need the same new setting, ask the form-builder maintainers to add a **token** to
`form-container.css` instead. Every site then gets it through the form block sync.

## Brand JavaScript (optional)

A brand or theme can also have a `.js` file (the `JS` column). Its default export holds optional
hooks: `onRender`, `validators` (custom field checks a field picks under **Brand check**),
`beforeSubmit`, `afterSubmit`, `onStep`, `visitorFromProfile`. A theme's hook wins over the brand's;
validators are merged. Example: `blocks/form-container/brands/default/brand.js` (`usta-number`,
`not-in-past`). Details: [tools/form-builder/README.md](tools/form-builder/README.md), "Brands and
themes". A brand's JS runs on every page that uses it, so only trusted people should edit it.

## Checklist

- [ ] Text on `--fc-bg`, `--fc-field-bg` and `--fc-option-bg`, and `--fc-on-accent` on
      `--fc-accent`, meet **WCAG AA** contrast (4.5:1 for text)
- [ ] Keyboard focus is visible (set `--fc-focus` on light backgrounds)
- [ ] Media queries use the project breakpoints, `min-width` only: 768 / 1024 / 1280
- [ ] Everything is scoped to `.form-container.fc-brand-<ID>` or `.fc-theme-<ID>`
- [ ] Files are outside `blocks/form-container/` in site repos
- [ ] Rows added to the org sheet, sheet previewed **and** published
- [ ] Brand added to each site's settings sheet **brands** tab (or that tab left empty)
- [ ] Checked in Form Builder's preview and on a preview page
