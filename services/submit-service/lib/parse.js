/*
 * The request → a submission. The form block (blocks/form-container/submit-service.js) sends:
 *   JSON       { form, formId, page, data, captchaToken }
 *   multipart  a `submission` part with that JSON (files as { file: name }), plus one part per
 *              file, named by its field (repeated for several files)
 * The action runs with `raw-http: true`, so the body arrives as __ow_body (base64 for binary
 * content types such as multipart).
 */

export const MAX_BODY = 1024 * 1024; // Adobe I/O Runtime: 1 MB per web action request

export function bodyBuffer(params, contentType) {
  const raw = params.__ow_body ?? '';
  if (Buffer.isBuffer(raw)) return raw;
  const s = String(raw);
  if (params.__ow_isBase64) return Buffer.from(s, 'base64');
  // I/O Runtime passes JSON either as text or base64 (depending on the runtime version):
  // JSON text starts with { or [, which base64 never does ("ey…" / "W…")
  if (/^application\/json/i.test(contentType)) {
    return Buffer.from(s, /^\s*[{[]/.test(s) ? 'utf8' : 'base64');
  }
  const textual = /^(text\/|application\/x-www-form-urlencoded)/i.test(contentType);
  return Buffer.from(s, textual ? 'utf8' : 'base64');
}

/**
 * @returns {Promise<{ form, formId, page, data, captchaToken,
 *   files: { [field]: [{ name, type, size, buffer }] } }>}
 */
export async function parseSubmission(params, headers) {
  const type = String(headers['content-type'] || '');
  const body = bodyBuffer(params, type);
  if (body.length > MAX_BODY) throw Object.assign(new Error('The submission is too large.'), { status: 413 });
  let sub;
  const files = {};
  if (/^multipart\/form-data/i.test(type)) {
    const form = await new Request('http://local/', { method: 'POST', headers: { 'content-type': type }, body }).formData();
    sub = JSON.parse(String(form.get('submission') || '{}'));
    await Promise.all([...form.entries()].map(async ([k, v]) => {
      if (k === 'submission' || typeof v === 'string') return;
      (files[k] ||= []).push({
        name: v.name, type: v.type, size: v.size, buffer: Buffer.from(await v.arrayBuffer()),
      });
    }));
  } else if (/^application\/json/i.test(type)) {
    sub = JSON.parse(body.toString('utf8') || '{}');
  } else {
    throw Object.assign(new Error('Send JSON or multipart/form-data.'), { status: 415 });
  }
  return {
    form: String(sub.form || ''),
    formId: String(sub.formId || ''),
    page: String(sub.page || ''),
    data: sub.data && typeof sub.data === 'object' ? sub.data : {},
    captchaToken: String(sub.captchaToken || ''),
    files,
  };
}
