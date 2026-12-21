/*
 * form-container robot check (captcha) — for forms anyone may send (Requires Sign-in = false).
 *
 * Form row:  Captcha        blank (none) | turnstile (Cloudflare Turnstile) | recaptcha (Google
 *                           reCAPTCHA v2, the checkbox)
 *            Captcha Field  where the token goes in what is sent (default captchaToken)
 * Site settings (settings tab of /configs/form-builder): turnstile-site-key, recaptcha-site-key.
 * The site key is public; the SECRET key and the check of the token belong on the server that
 * receives the form (see docs/submit-service-proposal.md): this file only gets a token.
 * The provider's script is loaded from its fixed address (never from a sheet). In the Form
 * Builder preview a placeholder stands in (real site keys only work on the site's own domain).
 * If the check can't load, saving is blocked with a message rather than sent unchecked.
 */
import { text } from './form-utils.js';
import { msg } from './messages.js';

export const PROVIDERS = {
  turnstile: {
    label: 'Cloudflare Turnstile',
    script: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=fcTurnstileReady',
    ready: 'fcTurnstileReady',
    api: () => window.turnstile,
    keySetting: 'turnstile-site-key',
  },
  recaptcha: {
    label: 'Google reCAPTCHA',
    script: 'https://www.google.com/recaptcha/api.js?render=explicit&onload=fcRecaptchaReady',
    ready: 'fcRecaptchaReady',
    api: () => window.grecaptcha,
    keySetting: 'recaptcha-site-key',
  },
};

const loading = {};
function loadProvider(id) {
  const p = PROVIDERS[id];
  if (p.api()?.render) return Promise.resolve(p.api());
  if (!loading[id]) {
    loading[id] = new Promise((ok, fail) => {
      window[p.ready] = () => ok(p.api());
      const s = document.createElement('script');
      s.src = p.script;
      s.async = true;
      s.defer = true;
      s.onerror = () => fail(new Error(`${p.label} could not be loaded`));
      document.head.append(s);
      setTimeout(() => fail(new Error(`${p.label} timed out`)), 15000);
    });
  }
  return loading[id];
}

/** The provider a form row asks for ('' = none). */
export const captchaOf = (row) => {
  const id = text(row?.Captcha).toLowerCase();
  return PROVIDERS[id] ? id : '';
};

/**
 * Put the robot check in a form.
 * @param {object} o
 * @param {string} o.provider   turnstile | recaptcha
 * @param {string} o.siteKey    the site's public key
 * @param {boolean} o.preview   the Form Builder preview: a placeholder only
 * @returns {{ el: HTMLElement, token(): string, reset(): void, required: boolean }}
 */
export function mountCaptcha({ provider, siteKey, preview }) {
  const p = PROVIDERS[provider];
  const el = document.createElement('div');
  el.className = 'fc-item fc-captcha';
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', msg('captcha-label'));
  const box = document.createElement('div');
  box.className = 'fc-captcha-widget';
  const note = document.createElement('p');
  note.className = 'fc-captcha-note';
  note.setAttribute('aria-live', 'polite');
  el.append(box, note);
  let token = '';
  let widget = null;
  let broken = false;

  if (preview) {
    note.textContent = msg('captcha-preview', { provider: p.label });
    return {
      el, token: () => 'preview', reset() {}, required: false,
    };
  }
  if (!siteKey) {
    broken = true;
    note.textContent = msg('captcha-failed');
    // eslint-disable-next-line no-console
    console.warn(`form-container: Captcha ${provider}: no ${p.keySetting} in the site settings`);
  } else {
    loadProvider(provider).then((api) => {
      const options = {
        sitekey: siteKey,
        callback: (t) => { token = t; note.textContent = ''; },
        'expired-callback': () => { token = ''; },
        'error-callback': () => { token = ''; note.textContent = msg('captcha-failed'); },
      };
      widget = api.render(box, options);
    }).catch((e) => {
      broken = true;
      note.textContent = msg('captcha-failed');
      // eslint-disable-next-line no-console
      console.warn(`form-container: ${e.message}`);
    });
  }
  return {
    el,
    required: true,
    token: () => token,
    /** Why the form can't be sent yet ('' = it can). */
    problem: () => {
      if (broken) return msg('captcha-failed');
      return token ? '' : msg('captcha-required');
    },
    showProblem(message) { note.textContent = message; },
    reset() {
      token = '';
      if (widget === null || widget === undefined) return;
      try { p.api()?.reset(widget); } catch { /* the widget is gone: nothing to reset */ }
    },
  };
}
