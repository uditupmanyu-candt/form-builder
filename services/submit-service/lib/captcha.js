/*
 * Verify a robot-check token with the provider (the SECRET key never leaves the server).
 *   turnstile  https://challenges.cloudflare.com/turnstile/v0/siteverify
 *   recaptcha  https://www.google.com/recaptcha/api/siteverify
 */
const VERIFY = {
  turnstile: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
  recaptcha: 'https://www.google.com/recaptcha/api/siteverify',
};

/** @returns {Promise<{ ok: boolean, reason?: string }>} */
export async function verifyCaptcha(provider, token, secret, remoteIp = '', fetchImpl = fetch) {
  if (!VERIFY[provider]) return { ok: false, reason: `unknown robot check "${provider}"` };
  if (!secret) return { ok: false, reason: `no secret for ${provider}` };
  if (!token) return { ok: false, reason: 'no token' };
  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set('remoteip', remoteIp);
  try {
    const resp = await fetchImpl(VERIFY[provider], { method: 'POST', body });
    const json = await resp.json();
    return json.success ? { ok: true } : { ok: false, reason: (json['error-codes'] || []).join(', ') || 'refused' };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}
