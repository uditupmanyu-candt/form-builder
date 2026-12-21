/*
 * Email, plug and play: EMAIL_PROVIDER picks an adapter. Each adapter is one file with
 * `send(message, config)`; register a new one in ADAPTERS below.
 *
 * message = { from, to: [addresses], replyTo?, subject, text, html, attachments: [{ filename,
 *             contentType, content (Buffer) }] }
 */
import graph from './graph.js';
import sendgrid from './sendgrid.js';
import smtp from './smtp.js';
import log from './log.js';

export const ADAPTERS = {
  graph, sendgrid, smtp, log,
};

export function emailAdapter(provider) {
  const adapter = ADAPTERS[String(provider || 'log').toLowerCase()];
  if (!adapter) throw new Error(`EMAIL_PROVIDER "${provider}" is not one of: ${Object.keys(ADAPTERS).join(', ')}`);
  return adapter;
}

const ADDRESS = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[^\s@<>()[\],;:"]{2,}$/;
/** An address, or '' (no spaces, line breaks or display names: nothing to inject into headers). */
export const cleanAddress = (a) => (ADDRESS.test(String(a ?? '').trim()) ? String(a).trim() : '');
/** A one-line header value (subject): no line breaks, at most 200 characters. */
export const oneLine = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

/** The email body for a submission: plain text and HTML (every value escaped). */
export function renderEmail({
  title, lines, page, submittedAt, id,
}) {
  const textBody = [
    title, '',
    ...lines.map((l) => `${l.label}: ${l.value}`), '',
    `Sent from: ${page}`, `At: ${submittedAt}`, `Reference: ${id}`,
  ].join('\n');
  const rowsHtml = lines.map((l) => `<tr><th align="left" valign="top" style="padding:4px 12px 4px 0">${escapeHtml(l.label)}</th><td style="padding:4px 0;white-space:pre-wrap">${escapeHtml(l.value)}</td></tr>`).join('');
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif">
<h2>${escapeHtml(title)}</h2><table>${rowsHtml}</table>
<p style="color:#666;font-size:12px">Sent from ${escapeHtml(page)} at ${escapeHtml(submittedAt)} · Reference ${escapeHtml(id)}</p>
</body></html>`;
  return { text: textBody, html };
}
