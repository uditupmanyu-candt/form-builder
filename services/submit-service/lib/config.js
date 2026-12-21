/*
 * The service's configuration: App Builder action inputs (app.config.yaml), filled from the
 * project's environment (.env locally, the Developer Console / `aio app deploy` for real).
 * Secrets live here only, never in a form, a sheet or the browser.
 *
 *   SITES              JSON: which sites may send, and how to reach them, e.g.
 *                      { "uditupmanyu-candt/usta-coaching": {
 *                          "origins": ["https://main--usta-coaching--uditupmanyu-candt.aem.page", …],
 *                          "formHost": "https://main--usta-coaching--uditupmanyu-candt.aem.live",
 *                          "sourceApi": "https://api.aem.live/uditupmanyu-candt/sites/usta-coaching/source",
 *                          "sheetToken": "…", "sheetAuth": "token" } }
 *   TURNSTILE_SECRET, RECAPTCHA_SECRET   the robot checks' secret keys
 *   EMAIL_PROVIDER     graph | sendgrid | smtp | log (log = nothing sent: development, tests)
 *   EMAIL_FROM         the sender address
 *   EMAIL_TO_DOMAINS   comma-separated domains a form's "Email to" may use (blank = any)
 *   GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET   Microsoft Graph (Entra app)
 *   SENDGRID_API_KEY   SendGrid
 *   SMTP_URL           smtp(s)://user:pass@host:port
 *   WEBHOOK_SECRET     signs webhook calls (X-Form-Signature: sha256=…)
 *   WEBHOOK_HOSTS      comma-separated hosts a form's Webhook may call (required for webhooks)
 *   MAX_RECIPIENTS     at most this many "Email to" addresses (default 10)
 */

const list = (v) => String(v ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

/** The site whose pages may send from this origin, or null. */
export function siteForOrigin(sites, origin) {
  const o = String(origin || '').toLowerCase().replace(/\/$/, '');
  if (!o) return null;
  const hit = Object.entries(sites).find(([, s]) => (s.origins || [])
    .some((allowed) => String(allowed).toLowerCase().replace(/\/$/, '') === o));
  return hit ? { id: hit[0], ...hit[1] } : null;
}

export function loadConfig(params = {}) {
  let sites = {};
  try {
    sites = typeof params.SITES === 'string' ? JSON.parse(params.SITES || '{}') : (params.SITES || {});
  } catch {
    sites = {};
  }
  return {
    sites,
    secrets: { turnstile: params.TURNSTILE_SECRET || '', recaptcha: params.RECAPTCHA_SECRET || '' },
    email: {
      provider: String(params.EMAIL_PROVIDER || 'log').toLowerCase(),
      from: params.EMAIL_FROM || '',
      toDomains: list(params.EMAIL_TO_DOMAINS),
      maxRecipients: Math.max(1, Number(params.MAX_RECIPIENTS) || 10),
      graph: {
        tenant: params.GRAPH_TENANT_ID || '', clientId: params.GRAPH_CLIENT_ID || '', secret: params.GRAPH_CLIENT_SECRET || '',
      },
      sendgridKey: params.SENDGRID_API_KEY || '',
      smtpUrl: params.SMTP_URL || '',
    },
    webhook: { secret: params.WEBHOOK_SECRET || '', hosts: list(params.WEBHOOK_HOSTS) },
  };
}
