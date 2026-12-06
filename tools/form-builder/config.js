/*
 * Form Builder — per-site configuration.
 *
 * Each site keeps ONE sheet in its content: /configs/form-builder.json (a multi-sheet
 * workbook). Authors edit it like any sheet; no code change is needed to add a brand or a
 * preset. When the sheet is missing or broken the builder behaves exactly as before: no brand,
 * the four built-in starters, and the default folder.
 *
 *   brands    ID | Label | Description | Default Folder
 *             ID = lowercase letters, digits and dashes. The brand's CSS / JS live in the CODE
 *             repo at blocks/form-container/brands/<id>/<id>.css|.js (never a URL from a sheet).
 *   presets   ID | Label | Description | Source | Brands | Order
 *             Source = `starter:<id>` (built in) or the path of any form in content
 *             (/forms/presets/coach-signup). Brands = blank (all) or `brand-a, brand-b`.
 *   settings  key | value
 *             default-brand, default-folder, presets-folder, allow-blank (true|false),
 *             profile-endpoint (visitor data, e.g. https://services.example.com/v1/profile/lightweight)
 *
 * Pure logic + one fetch; no DOM. See README.md in this folder for an example sheet.
 */
import { rows, text } from './model.js';

export const CONFIG_PATH = '/configs/form-builder';
export const DEFAULT_FOLDER = '/drafts/udit/form';

/** The starters shipped with the builder (tools/form-builder/starters/<id>.json). */
export const BUILT_IN_STARTERS = [
  { id: 'blank', label: 'Blank', description: 'An empty form. Add fields, sections and a button with + Add.' },
  { id: 'contact', label: 'Contact', description: 'Name, email, topic, message; phone and call-back day when "Phone" is chosen.' },
  { id: 'registration', label: 'Registration', description: 'Attendee details, in-person or virtual, travel, sessions, age check.' },
  { id: 'survey', label: 'Survey', description: 'Rating with follow-up questions, plus newsletter preferences.' },
  { id: 'wizard', label: 'Wizard', description: 'Three steps with Back / Next, a progress counter and a thank-you screen.' },
  { id: 'member-only', label: 'Member-only', description: 'Sections that appear only for signed-in members, using visitor data.' },
  // demos rebuilt from ustacoaching.com's own multi-step pop-ups
  { id: 'usta-quiz', label: 'USTA coaching quiz', description: 'ustacoaching.com quiz: questions change with your answers; the result screen is picked by rules.' },
  { id: 'usta-onboarding', label: 'USTA onboarding', description: 'ustacoaching.com onboarding: coaching questions, demographics, fast-track; closing screen by visitor (school partner).' },
  { id: 'api-profile', label: 'Coach profile (sample API)', description: 'Pre-filled from sample API data, options loaded from the API, and a section only signed-in Pro Plus members see.' },
  { id: 'usta-join', label: 'USTA join', description: 'ustacoaching.com Join: personal info, provider type (non-members only), business, referral, package by age with a Safe Play check.' },
];

export const BRAND_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SETTING_KEYS = ['default-brand', 'default-folder', 'presets-folder', 'allow-blank', 'profile-endpoint'];

const isFolder = (v) => /^\/[^?#\s]*$/.test(v);
const asFolder = (v) => (text(v) ? `/${text(v).replace(/^\/+|\/+$/g, '')}`.replace(/\/{2,}/g, '/') : '');
const list = (v) => text(v).split(',').map((s) => s.trim()).filter(Boolean);
const on = (v) => /^(true|yes|1|on)$/i.test(text(v));
const off = (v) => /^(false|no|0|off)$/i.test(text(v));

/** Built-in preset rows, as if the sheet listed them all (used when there is no sheet). */
const builtInPresets = () => BUILT_IN_STARTERS.map((s, i) => ({
  id: s.id, label: s.label, description: s.description, source: `starter:${s.id}`, brands: [], order: i,
}));

/** The configuration a site gets when it has no config sheet. */
export function defaultConfig() {
  return {
    brands: [],
    presets: builtInPresets(),
    settings: {
      defaultBrand: '', defaultFolder: DEFAULT_FOLDER, presetsFolder: '', allowBlank: true, profileEndpoint: '',
    },
    warnings: [],
    fromSheet: false,
  };
}

/**
 * A config workbook → { brands, presets, settings, warnings }. Invalid rows are skipped with a
 * warning (shown to the author once), never thrown: a typo must not lock authors out.
 */
export function parseConfig(json) {
  const config = defaultConfig();
  if (!json || typeof json !== 'object') return config;
  config.fromSheet = true;
  const warn = (message) => config.warnings.push(message);

  /* brands */
  const seen = new Set();
  rows(json, 'brands').forEach((r, i) => {
    const id = text(r.ID).toLowerCase();
    if (!id) return;
    if (!BRAND_ID.test(id)) { warn(`Brand row ${i + 1}: "${r.ID}" is not a valid ID (use lowercase letters, digits and dashes).`); return; }
    if (seen.has(id)) { warn(`Brand "${id}" is listed twice: the first row is used.`); return; }
    seen.add(id);
    const folder = asFolder(r['Default Folder']);
    if (folder && !isFolder(folder)) warn(`Brand "${id}": "${r['Default Folder']}" is not a folder path.`);
    config.brands.push({
      id, label: text(r.Label) || id, description: text(r.Description), defaultFolder: isFolder(folder) ? folder : '',
    });
  });

  /* settings */
  const raw = {};
  rows(json, 'settings').forEach((r) => {
    const key = text(r.key ?? r.Key).toLowerCase();
    if (!key) return;
    if (!SETTING_KEYS.includes(key)) { warn(`Unknown setting "${key}" is ignored.`); return; }
    raw[key] = text(r.value ?? r.Value);
  });
  const { settings } = config;
  if (raw['default-brand']) {
    if (seen.has(raw['default-brand'].toLowerCase())) settings.defaultBrand = raw['default-brand'].toLowerCase();
    else warn(`default-brand "${raw['default-brand']}" is not in the brands tab.`);
  }
  if (raw['default-folder']) {
    if (isFolder(asFolder(raw['default-folder']))) settings.defaultFolder = asFolder(raw['default-folder']);
    else warn(`default-folder "${raw['default-folder']}" is not a folder path.`);
  }
  if (raw['presets-folder']) {
    if (isFolder(asFolder(raw['presets-folder']))) settings.presetsFolder = asFolder(raw['presets-folder']);
    else warn(`presets-folder "${raw['presets-folder']}" is not a folder path.`);
  }
  if (raw['allow-blank'] && off(raw['allow-blank'])) settings.allowBlank = false;
  else if (raw['allow-blank'] && !on(raw['allow-blank'])) warn(`allow-blank should be true or false (got "${raw['allow-blank']}").`);
  if (raw['profile-endpoint']) {
    try {
      const url = new URL(raw['profile-endpoint']);
      if (url.protocol === 'https:') settings.profileEndpoint = url.href;
      else warn('profile-endpoint must be an https:// address.');
    } catch { warn(`profile-endpoint "${raw['profile-endpoint']}" is not a web address.`); }
  }

  /* presets (only when the tab has rows: an absent tab keeps the built-ins) */
  const presetRows = rows(json, 'presets').filter((r) => text(r.ID));
  if (presetRows.length) {
    const ids = new Set();
    config.presets = [];
    presetRows.forEach((r, i) => {
      const id = text(r.ID);
      const source = text(r.Source) || `starter:${id}`;
      if (ids.has(id)) { warn(`Preset "${id}" is listed twice: the first row is used.`); return; }
      const starter = source.match(/^starter:([a-z0-9-]+)$/i);
      if (starter && !BUILT_IN_STARTERS.some((s) => s.id === starter[1].toLowerCase())) {
        warn(`Preset "${id}": there is no built-in starter "${starter[1]}".`);
        return;
      }
      if (!starter && !source.startsWith('/')) { warn(`Preset "${id}": Source must be starter:<id> or a /path to a form.`); return; }
      const brands = list(r.Brands).map((b) => b.toLowerCase());
      brands.filter((b) => !seen.has(b)).forEach((b) => warn(`Preset "${id}" names brand "${b}", which is not in the brands tab.`));
      const order = Number.parseFloat(text(r.Order));
      ids.add(id);
      const starterId = starter ? starter[1].toLowerCase() : '';
      const builtIn = BUILT_IN_STARTERS.find((s) => s.id === starterId);
      config.presets.push({
        id,
        label: text(r.Label) || builtIn?.label || id,
        description: text(r.Description) || builtIn?.description || '',
        source: starter ? `starter:${starter[1].toLowerCase()}` : source.replace(/\.json$/i, ''),
        brands,
        order: Number.isFinite(order) ? order : 1000 + i,
      });
    });
  }
  return config;
}

/** The presets an author can start from for a brand, in Order (blank allowed or not). */
export function presetsFor(config, brandId = '') {
  const brand = text(brandId).toLowerCase();
  return config.presets
    .filter((p) => !p.brands.length || (brand && p.brands.includes(brand)))
    .filter((p) => config.settings.allowBlank || p.source !== 'starter:blank')
    .sort((a, b) => a.order - b.order);
}

/** Where a new form goes first: the brand's folder, else the site's, else the built-in default. */
export function startFolder(config, brandId = '') {
  const brand = config.brands.find((b) => b.id === text(brandId).toLowerCase());
  return brand?.defaultFolder || config.settings.defaultFolder || DEFAULT_FOLDER;
}

/** The brand a new form starts with. */
export const defaultBrand = (config) => config.settings.defaultBrand || '';

/**
 * Load the site's config. `getSheet(path)` is the builder's reader (Document Authoring / AEM
 * source API, or the local site when opened outside Document Authoring). Never throws.
 */
export async function loadConfig(getSheet) {
  try {
    return parseConfig(await getSheet(CONFIG_PATH));
  } catch (e) {
    const config = defaultConfig();
    if (!/no sheet/i.test(String(e?.message))) {
      config.warnings.push(`The site's form builder settings (${CONFIG_PATH}.json) could not be read: ${e.message} Using the defaults.`);
    }
    return config;
  }
}

/** A new or updated `presets` row in a config workbook (for "Save as preset"). */
export function upsertPresetRow(json, preset) {
  const wb = json && typeof json === 'object' ? JSON.parse(JSON.stringify(json)) : {};
  const columns = ['ID', 'Label', 'Description', 'Source', 'Brands', 'Order'];
  const key = Object.keys(wb).find((k) => k.toLowerCase() === 'presets') || 'presets';
  if (!wb[key]) {
    wb[key] = {
      total: 0, offset: 0, limit: 0, data: [], ':colWidths': [],
    };
    // keep the built-ins visible: a new presets tab would otherwise replace them all
    builtInPresets().forEach((p) => wb[key].data.push({
      ID: p.id, Label: p.label, Description: p.description, Source: p.source, Brands: '', Order: String(p.order),
    }));
    if (Array.isArray(wb[':names'])) wb[':names'].push(key);
  }
  const data = wb[key].data.filter((r) => Object.values(r).some((v) => text(v)));
  const values = {
    ID: preset.id,
    Label: preset.label,
    Description: preset.description || '',
    Source: preset.source,
    Brands: (preset.brands || []).join(', '),
    Order: String(preset.order ?? data.length),
  };
  const existing = data.find((r) => text(r.ID) === preset.id);
  if (existing) Object.assign(existing, values);
  else data.push(Object.fromEntries(columns.map((c) => [c, values[c] ?? ''])));
  wb[key].data = data;
  wb[key].total = data.length;
  wb[key].limit = data.length;
  if (!wb[':type']) wb[':type'] = 'multi-sheet';
  if (!wb[':version']) wb[':version'] = 3;
  if (!Array.isArray(wb[':names'])) wb[':names'] = Object.keys(wb).filter((k) => !k.startsWith(':'));
  return wb;
}
