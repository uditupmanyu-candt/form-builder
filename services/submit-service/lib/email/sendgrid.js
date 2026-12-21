/* SendGrid (Twilio): SENDGRID_API_KEY; EMAIL_FROM must be a verified sender or domain. */
export default {
  async send(message, config, fetchImpl = fetch) {
    if (!config.email.sendgridKey) throw new Error('SendGrid is not configured (SENDGRID_API_KEY)');
    const body = {
      personalizations: [{ to: message.to.map((email) => ({ email })) }],
      from: { email: message.from },
      ...(message.replyTo ? { reply_to: { email: message.replyTo } } : {}),
      subject: message.subject,
      content: [{ type: 'text/plain', value: message.text }, { type: 'text/html', value: message.html }],
      ...((message.attachments || []).length ? {
        attachments: message.attachments.map((a) => ({
          content: Buffer.from(a.content).toString('base64'), filename: a.filename, type: a.contentType, disposition: 'attachment',
        })),
      } : {}),
    };
    const resp = await fetchImpl('https://api.sendgrid.com/v3/mail/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.email.sendgridKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!resp.ok) throw new Error(`SendGrid failed (${resp.status})`);
    return { provider: 'sendgrid' };
  },
};
