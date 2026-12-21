/*
 * Forward a submission to a webhook (Webhook on the form row): https only, and only to hosts in
 * WEBHOOK_HOSTS (so a form can't make the service call arbitrary addresses). The JSON body is
 * signed: X-Form-Signature: sha256=<HMAC-SHA256 of the body with WEBHOOK_SECRET>; the receiver
 * checks it. Files are sent as their names only.
 */
import { createHmac } from 'node:crypto';

export function webhookAllowed(url, hosts) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && hosts.includes(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export const sign = (body, secret) => `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

export async function callWebhook(url, payload, { secret, hosts }, fetchImpl = fetch) {
  if (!webhookAllowed(url, hosts)) throw new Error(`Webhook ${url} is not https or not in WEBHOOK_HOSTS`);
  if (!secret) throw new Error('WEBHOOK_SECRET is not set');
  const body = JSON.stringify(payload);
  const resp = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Form-Signature': sign(body, secret) },
    body,
    signal: AbortSignal.timeout(10000),
  });
  if (!resp.ok) throw new Error(`Webhook answered ${resp.status}`);
  return { status: resp.status };
}
