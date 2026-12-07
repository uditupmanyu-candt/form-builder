/**
 * Visitor data for the form-container block — who is visiting, as SEGMENT values its rules can
 * use (`visitor.isMember`, `visitor.age >= 18`, `visitor.package = PRO` …).
 *
 * This is a COPY of the logic in scripts/user-context.js, which the `form` block, header, cards
 * and wizard links keep using unchanged. Same segment rules and the same `?as=` session key: if
 * the segment rules change in one, change them in the other too.
 *
 * - One profile call per page for form-container, made only when a form asks for visitor
 *   data AND the visitor is signed in.
 * - Only derived values are exposed (age, under18 …), never the raw profile (date of birth …).
 * - The values only decide what is put on the page: the APIs enforce every rule themselves.
 *   They are never submitted with a form (form-container enforces that).
 * - A 401 means signed out. Any other failure gives the signed-out values with `error: true`,
 *   so a slow API never tells a member to sign in.
 * - Test personas (fake profile responses, from content: see below): `?as=<id>` on localhost and
 *   *.aem.page ONLY (`?as=off` clears it, kept for the browser session), or set by the Form
 *   Builder preview. Never active on *.aem.live or production, and never mixed with a real
 *   sign-in: with a persona no profile call is made.
 *
 * The persona list comes from content, so authors manage it without code: the sheet named by the
 * site settings' `personas-sheet` (a replica of GET /v1/profile/lightweight, one row per user with
 * the API's field names, e.g. /udit/drafts/udit/sample-api/v1/profile/lightweight), then the
 * settings sheet's `personas` tab (/configs/form-builder.json) on top.
 *
 * Where the profile comes from: page metadata `visitor-profile-endpoint`, else the site's form
 * builder settings (/configs/form-builder.json → settings → profile-endpoint). https only.
 *
 * The segment rules are the source site's own predicates (migration-work/source-logic/*.md, read
 * from clientlib-vue 2026-12-02; fields confirmed by USTA: membership.status,
 * membership.packageCode, safePlayStatus, dateOfBirth). "Active" means three things on the source:
 * - isMember / state "active" = ACTIVE or CANCELED/PENDING_EXPIRATION
 * - hasAccess = the above or SUSPENDED (learning, My Schools, Team / PE / Partner pages)
 * - hasMembership = any membership record, even LAPSED / INACTIVE (onboarding teaser)
 * - paid package = (active or SUSPENDED) and packageCode RALLY / PRO / PRO_PLUS
 * - Safe Play ok = safePlayStatus APPROVED;  age = whole years since dateOfBirth
 */
import { fetchSignedIn, isSignedIn } from './auth.js';

const STORAGE_KEY = 'form-preview-as';
const ACTIVE = ['ACTIVE', 'CANCELED/PENDING_EXPIRATION'];
const PAID = ['RALLY', 'PRO', 'PRO_PLUS'];
// source TIER_ORDER (downgrade guard, tier cards): -1 = no package
const TIER_ORDER = ['BASELINE', 'RALLY', 'PRO', 'PRO_PLUS'];

/**
 * Every visitor value a rule can use: the builder's pickers and its unknown-name check read
 * this list, so the builder and the site always agree. `legacy` = the same value's `user…` name
 * in scripts/user-context.js (checked by the parity test).
 */
export const VISITOR_FIELDS = [
  {
    name: 'signedIn', type: 'boolean', label: 'Is signed in', legacy: 'userIsSignedIn',
  },
  {
    name: 'state',
    type: 'text',
    label: 'Membership state',
    legacy: 'userState',
    values: [['signedout', 'Signed out'], ['none', 'No membership'], ['active', 'Active'], ['lapsed', 'Lapsed'], ['suspended', 'Suspended']],
  },
  {
    name: 'membershipStatus',
    type: 'text',
    label: 'Membership status (raw)',
    legacy: 'userMembershipStatus',
    values: [['', '(none)'], ['ACTIVE', 'ACTIVE'], ['CANCELED/PENDING_EXPIRATION', 'CANCELED/PENDING_EXPIRATION'], ['LAPSED', 'LAPSED'], ['SUSPENDED', 'SUSPENDED'], ['INACTIVE', 'INACTIVE'], ['CANCELED', 'CANCELED']],
  },
  {
    name: 'package',
    type: 'text',
    label: 'Package',
    legacy: 'userPackage',
    values: [['', 'No package'], ['BASELINE', 'Baseline'], ['RALLY', 'Rally'], ['PRO', 'Pro'], ['PRO_PLUS', 'Pro Plus']],
  },
  {
    name: 'packageCode',
    type: 'text',
    label: 'Package code (whatever the membership status)',
    legacy: 'userPackageCode',
    values: [['', 'No package'], ['BASELINE', 'Baseline'], ['RALLY', 'Rally'], ['PRO', 'Pro'], ['PRO_PLUS', 'Pro Plus']],
  },
  {
    name: 'tierOrder', type: 'number', label: 'Package level (-1 none … 3 Pro Plus)', legacy: 'userTierOrder', min: -1, max: 3,
  },
  {
    name: 'isMember', type: 'boolean', label: 'Is an active member', legacy: 'userIsMember',
  },
  {
    name: 'hasAccess', type: 'boolean', label: 'Has member access (active or suspended)', legacy: 'userHasAccess',
  },
  {
    name: 'hasMembership', type: 'boolean', label: 'Has any membership record', legacy: 'userHasMembership',
  },
  {
    name: 'isPaid', type: 'boolean', label: 'Has a paid package', legacy: 'userIsPaid',
  },
  {
    name: 'safePlay',
    type: 'text',
    label: 'Safe Play status',
    legacy: 'userSafePlay',
    values: [['', '(none)'], ['APPROVED', 'Approved'], ['PENDING', 'Pending'], ['NOTSTARTED', 'Not started'], ['NOTAPPROVED', 'Not approved'], ['EXPIRED', 'Expired']],
  },
  {
    name: 'safePlayApproved', type: 'boolean', label: 'Safe Play approved', legacy: 'userIsSafePlayApproved',
  },
  {
    name: 'age', type: 'number', label: 'Age (-1 when unknown)', legacy: 'userAge', min: -1, max: 120,
  },
  {
    name: 'under18', type: 'boolean', label: 'Is under 18', legacy: 'userIsUnder18',
  },
  {
    name: 'coachType',
    type: 'text',
    label: 'Coach type',
    legacy: 'userCoachType',
    values: [['', '(none)'], ['PARENT_GUARDIAN_COACH', 'Parent / guardian coach'], ['VOLUNTEER_OR_EMERGING_COACH', 'Volunteer or emerging coach'], ['PT_PROF_COACH', 'Part-time professional coach'], ['FT_PROF_COACH', 'Full-time professional coach'], ['COLLEGE_COACH', 'College coach'], ['SCHOOL_COACH', 'School coach']],
  },
  {
    name: 'schoolPartner', type: 'boolean', label: 'Is a school partner', legacy: 'userIsSchoolPartner',
  },
  {
    name: 'isPeTeacher', type: 'boolean', label: 'Is a PE teacher', legacy: 'userIsPeTeacher',
  },
  {
    name: 'hasReceivedInvitations', type: 'boolean', label: 'Has received school invitations', legacy: 'userHasReceivedInvitations',
  },
  {
    name: 'hasSentInvitations', type: 'boolean', label: 'Has sent school invitations', legacy: 'userHasSentInvitations',
  },
  {
    name: 'error', type: 'boolean', label: 'Visitor details could not be loaded', legacy: '',
  },
  {
    name: 'persona', type: 'text', label: 'Test persona (preview hosts only)', legacy: '',
  },
];

export const VISITOR_PREFIX = 'visitor.';

/** whole years since a yyyy-mm-dd date, in local time (null when missing / invalid) */
function ageFrom(dateOfBirth) {
  const [y, m, d] = String(dateOfBirth || '').split('-').map(Number);
  if (!y || !m || !d) return null;
  const now = new Date();
  let years = now.getFullYear() - y;
  // before this year's birthday (local calendar: a `new Date('yyyy-mm-dd')` would be UTC midnight)
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) years -= 1;
  return years;
}

/**
 * The visitor values from a /profile/lightweight response (null = signed out). This is the
 * default (USTA) provider; a brand can supply its own with the same shape.
 * @param {object|null} profile
 * @returns {Record<string, string|number|boolean>}
 */
export function visitorFromProfile(profile) {
  if (!profile) {
    return {
      signedIn: false,
      state: 'signedout',
      membershipStatus: '',
      package: '',
      packageCode: '',
      tierOrder: -1,
      isMember: false,
      hasAccess: false,
      hasMembership: false,
      isPaid: false,
      safePlay: '',
      safePlayApproved: false,
      age: -1,
      under18: false,
      coachType: '',
      schoolPartner: false,
      isPeTeacher: false,
      hasReceivedInvitations: false,
      hasSentInvitations: false,
    };
  }
  const status = profile.membership?.status || '';
  const pkg = profile.membership?.packageCode || '';
  let state = 'none';
  if (ACTIVE.includes(status)) state = 'active';
  else if (status === 'LAPSED') state = 'lapsed';
  else if (status === 'SUSPENDED') state = 'suspended';
  const years = ageFrom(profile.dateOfBirth);
  const hasPackage = state !== 'none';
  return {
    signedIn: true,
    state,
    membershipStatus: status,
    package: hasPackage ? pkg : '',
    // the package code whatever the status (as user-context.js; source hasBaselineMembershipOnly)
    packageCode: pkg,
    tierOrder: hasPackage ? TIER_ORDER.indexOf(pkg) : -1,
    isMember: state === 'active',
    hasAccess: state === 'active' || state === 'suspended',
    hasMembership: !!status,
    isPaid: (state === 'active' || state === 'suspended') && PAID.includes(pkg),
    safePlay: profile.safePlayStatus || '',
    safePlayApproved: profile.safePlayStatus === 'APPROVED',
    age: years ?? -1,
    under18: years !== null && years < 18,
    coachType: profile.coachType || '',
    // not in /profile/lightweight (USTA): GET /profile/me/school-partner/info gives `schoolInfo`
    // (as in scripts/user-context.js). The top-level `isSchoolPartner` is the older shape, still
    // used by the sample users sheets.
    schoolPartner: !!(profile.schoolInfo?.isSchoolPartner || profile.isSchoolPartner),
    isPeTeacher: !!profile.schoolInfo?.isPeTeacher,
    hasReceivedInvitations: !!profile.schoolInfo?.hasReceivedInvitations,
    hasSentInvitations: !!profile.schoolInfo?.hasSentInvitations,
  };
}

/** Visitor values under the `user…` names scripts/user-context.js uses (for the parity test). */
export function toLegacy(visitor) {
  return Object.fromEntries(VISITOR_FIELDS.filter((f) => f.legacy)
    .map((f) => [f.legacy, visitor[f.name]]));
}

/** "Preview as" (`?as=`) is allowed on local and preview hosts only — never live / production. */
export function previewAllowed() {
  const { hostname } = window.location;
  return hostname === 'localhost' || hostname.endsWith('.aem.page');
}

/**
 * The Form Builder (an authoring tool, /tools/form-builder…). Document Authoring may serve it
 * from the site's *.aem.live host, so its preview may use test personas there too. Real pages on
 * *.aem.live never do: `?as=` stays preview-host only.
 */
export function inFormBuilder() {
  return window.location.pathname.startsWith('/tools/form-builder');
}

const personasAllowed = () => previewAllowed() || inFormBuilder();

const yes = (v) => /^(true|yes|1|x)$/i.test(String(v ?? '').trim());
const cell = (r, ...names) => {
  const key = Object.keys(r || {}).find((k) => names.some((n) => k.trim().toLowerCase() === n));
  return key ? String(r[key] ?? '').trim() : '';
};

/**
 * Personas from the site settings sheet (/configs/form-builder.json, `personas` tab), so authors
 * can add, change or hide test personas without code. One row per persona:
 *   ID | Label | Signed In | Membership | Package | Safe Play | Age | Coach Type | School Partner
 *   | Show
 *   Membership = ACTIVE, CANCELED/PENDING_EXPIRATION, LAPSED, SUSPENDED, INACTIVE, CANCELED,
 *                or blank (no membership)
 *   Package    = BASELINE, RALLY, PRO, PRO_PLUS;  Safe Play = APPROVED, NOTSTARTED, EXPIRED
 *   Show = false hides a persona (also a built-in one, by its ID).
 * A row is turned into the same fake /profile/lightweight response the built-in personas use.
 * @returns {Record<string, { label: string, profile: object|null }|null>} null = hidden
 */
export function personasFromSheet(json) {
  const out = {};
  // the settings sheet's personas tab, a users sheet ({ data }) or plain rows
  const rows = (Array.isArray(json) && json) || json?.personas?.data || json?.data || [];
  rows.forEach((r) => {
    const id = cell(r, 'id').toLowerCase();
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) return;
    if (/^(false|no|0)$/i.test(cell(r, 'show'))) { out[id] = null; return; }
    // a replica of GET /v1/profile/lightweight: the API's own field names (membership.status …)
    const apiShaped = Object.keys(r).some((k) => k.includes('.') || ['safePlayStatus', 'dateOfBirth'].includes(k.trim()));
    if (apiShaped) {
      if (/^(false|no|0)$/i.test(cell(r, 'signed in'))) { out[id] = { label: cell(r, 'label') || id, profile: null }; return; }
      const profile = {};
      Object.entries(r).forEach(([k, v]) => {
        const key = k.trim();
        if (['id', 'label', 'signed in', 'show'].includes(key.toLowerCase()) || String(v ?? '').trim() === '') return;
        const value = /^(true|false)$/i.test(String(v).trim()) ? String(v).trim().toLowerCase() === 'true' : String(v).trim();
        const keys = key.split('.');
        let node = profile;
        keys.slice(0, -1).forEach((part) => { node[part] = node[part] && typeof node[part] === 'object' ? node[part] : {}; node = node[part]; });
        node[keys[keys.length - 1]] = value;
      });
      if (!profile.membership) profile.membership = {};
      out[id] = { label: cell(r, 'label') || id, profile };
      return;
    }
    if (!yes(cell(r, 'signed in')) && cell(r, 'signed in') !== '') {
      out[id] = { label: cell(r, 'label') || id, profile: null };
      return;
    }
    const age = Number.parseInt(cell(r, 'age'), 10);
    // born on 1 January: exactly `age` years old today
    const dob = Number.isFinite(age) ? `${new Date().getFullYear() - age}-01-01` : '';
    const status = cell(r, 'membership').toUpperCase();
    out[id] = {
      label: cell(r, 'label') || id,
      profile: {
        ...(dob ? { dateOfBirth: dob } : {}),
        safePlayStatus: cell(r, 'safe play').toUpperCase() || 'NOTSTARTED',
        ...(cell(r, 'coach type') ? { coachType: cell(r, 'coach type').toUpperCase() } : {}),
        ...(['school partner', 'pe teacher', 'invitations received', 'invitations sent'].some((c) => yes(cell(r, c))) ? {
          schoolInfo: {
            ...(yes(cell(r, 'school partner')) ? { isSchoolPartner: true } : {}),
            ...(yes(cell(r, 'pe teacher')) ? { isPeTeacher: true } : {}),
            ...(yes(cell(r, 'invitations received')) ? { hasReceivedInvitations: true } : {}),
            ...(yes(cell(r, 'invitations sent')) ? { hasSentInvitations: true } : {}),
          },
        } : {}),
        membership: status ? { status, packageCode: cell(r, 'package').toUpperCase() } : {},
      },
    };
  });
  return out;
}

let personasPromise;
/**
 * The test personas ({ id: { label, profile } }), loaded once, preview hosts and the Form
 * Builder only: the settings `personas-sheet`, then the settings sheet's `personas` tab (wins).
 */
export function loadPersonas() {
  if (!personasAllowed()) return Promise.resolve({});
  if (!personasPromise) {
    const read = (url) => fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    personasPromise = read('/configs/form-builder.json').then(async (settings) => {
      const all = {};
      const apply = (list) => Object.entries(list).forEach(([id, p]) => {
        if (p) all[id] = p; else delete all[id];
      });
      // settings `personas-sheet`: a sample users sheet in content (one row per kind of visitor)
      const sheet = (settings?.settings?.data || [])
        .find((r) => String(r.key ?? r.Key).trim().toLowerCase() === 'personas-sheet');
      const path = String(sheet?.value ?? sheet?.Value ?? '').trim().replace(/\.json$/i, '');
      if (path.startsWith('/')) apply(personasFromSheet(await read(`${path}.json`)));
      // the settings sheet's own personas tab: adds, changes (same ID) or hides (Show = false)
      apply(personasFromSheet(settings));
      return all;
    });
  }
  return personasPromise;
}

let override = null; // persona id set by the Form Builder preview (wins over ?as=)

async function previewPersona() {
  if (!personasAllowed()) return null;
  const personas = await loadPersonas();
  // the builder preview never falls through to a real sign-in: unknown = signed out
  if (override) return personas[override] ? { name: override, ...personas[override] } : { name: 'signed-out', label: 'Signed out', profile: null };
  if (!previewAllowed()) return null; // ?as= only on preview hosts
  try {
    const param = new URLSearchParams(window.location.search).get('as');
    if (param === 'off') sessionStorage.removeItem(STORAGE_KEY);
    else if (param && personas[param]) sessionStorage.setItem(STORAGE_KEY, param);
    const name = sessionStorage.getItem(STORAGE_KEY);
    return name && personas[name] ? { name, ...personas[name] } : null;
  } catch {
    return null;
  }
}

let endpointPromise;
/** Where the signed-in visitor's profile is read (https only), or ''. */
function profileEndpoint() {
  if (!endpointPromise) {
    endpointPromise = (async () => {
      const safe = (v) => {
        try {
          const url = new URL(String(v || '').trim());
          return url.protocol === 'https:' ? url.href : '';
        } catch {
          return '';
        }
      };
      const meta = document.querySelector('meta[name="visitor-profile-endpoint"]')?.content;
      if (safe(meta)) return safe(meta);
      try {
        const resp = await fetch('/configs/form-builder.json');
        if (!resp.ok) return '';
        const json = await resp.json();
        const rows = json?.settings?.data || [];
        const row = rows.find((r) => String(r.key ?? r.Key).trim().toLowerCase() === 'profile-endpoint');
        return safe(row?.value ?? row?.Value);
      } catch {
        return '';
      }
    })();
  }
  return endpointPromise;
}

let sourcePromise;
/**
 * The visitor's profile for this page (cached): { profile, persona: {name,label}|null, error }.
 * @returns {Promise<{ profile: object|null, persona: object|null, error: boolean }>}
 */
export function visitorSource() {
  if (!sourcePromise) {
    sourcePromise = (async () => {
      const persona = await previewPersona();
      if (persona) {
        const { name, label } = persona;
        return { profile: persona.profile, persona: { name, label }, error: false };
      }
      if (!isSignedIn()) return { profile: null, persona: null, error: false };
      const endpoint = await profileEndpoint();
      if (!endpoint) return { profile: null, persona: null, error: false };
      try {
        const resp = await fetchSignedIn(endpoint, { headers: { Accept: 'application/json' } });
        if (!resp || resp.status === 401) return { profile: null, persona: null, error: false };
        if (!resp.ok) return { profile: null, persona: null, error: true };
        return { profile: await resp.json(), persona: null, error: false };
      } catch {
        return { profile: null, persona: null, error: true };
      }
    })();
  }
  return sourcePromise;
}

/**
 * The visitor for this page: frozen `visitor.*` values.
 * @param {{ provider?: (profile: object|null) => object }} [options] a brand's own mapping
 *   from its profile response (falls back to the default when it throws or returns nothing)
 * @returns {Promise<Readonly<Record<string, string|number|boolean>>>}
 */
export async function getVisitor({ provider } = {}) {
  const { profile, persona, error } = await visitorSource();
  let values = null;
  if (provider) {
    try {
      values = provider(profile);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('visitor provider failed, using the default', e);
    }
  }
  return Object.freeze({
    ...visitorFromProfile(profile), ...(values || {}), error, persona: persona?.name || '',
  });
}

/**
 * Form Builder preview only: show the page as a test persona. Accepted on preview hosts and in
 * the Form Builder only, never makes a profile call, never reads the author's own sign-in.
 * `''` = signed out.
 */
export function usePreviewPersona(name) {
  if (!personasAllowed()) return false;
  override = name || 'signed-out';
  sourcePromise = null;
  return true;
}
