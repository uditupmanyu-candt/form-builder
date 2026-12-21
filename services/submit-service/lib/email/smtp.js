/*
 * SMTP (any mail server): SMTP_URL = smtp(s)://user:password@host:port. Uses nodemailer, loaded
 * only when this adapter is used (an optional dependency).
 */
export default {
  async send(message, config) {
    if (!config.email.smtpUrl) throw new Error('SMTP is not configured (SMTP_URL)');
    let nodemailer;
    try {
      nodemailer = (await import('nodemailer')).default;
    } catch {
      throw new Error('SMTP needs the nodemailer package (npm install nodemailer)');
    }
    const transport = nodemailer.createTransport(config.email.smtpUrl);
    await transport.sendMail({
      from: message.from,
      to: message.to.join(', '),
      replyTo: message.replyTo || undefined,
      subject: message.subject,
      text: message.text,
      html: message.html,
      attachments: (message.attachments || []).map((a) => ({
        filename: a.filename, contentType: a.contentType, content: a.content,
      })),
    });
    return { provider: 'smtp' };
  },
};
