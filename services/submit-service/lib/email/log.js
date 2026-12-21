/*
 * log: sends nothing. Keeps the messages in memory (and logs a one-line summary): for
 * development and tests. Never use it in production: emails would be lost.
 */
export const outbox = [];

export default {
  async send(message) {
    outbox.push(message);
    // eslint-disable-next-line no-console
    console.log(`[submit-service] email (log only) to ${message.to.join(', ')}: ${message.subject}${message.attachments?.length ? ` + ${message.attachments.length} attachment(s)` : ''}`);
    return { provider: 'log' };
  },
};
