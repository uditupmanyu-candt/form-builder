/*
 * Microsoft Graph (Outlook / Microsoft 365): sends as EMAIL_FROM's mailbox with an Entra ID app
 * registration (application permission Mail.Send, admin consent; ideally limited to that
 * mailbox with an application access policy).
 * Config: GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET.
 */
async function token({ tenant, clientId, secret }, fetchImpl) {
  const resp = await fetchImpl(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: clientId, client_secret: secret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials',
    }),
  });
  const json = await resp.json();
  if (!resp.ok || !json.access_token) throw new Error(`Graph sign-in failed (${resp.status})`);
  return json.access_token;
}

export default {
  async send(message, config, fetchImpl = fetch) {
    const g = config.email.graph;
    if (!g.tenant || !g.clientId || !g.secret) throw new Error('Graph is not configured (GRAPH_TENANT_ID, GRAPH_CLIENT_ID, GRAPH_CLIENT_SECRET)');
    const access = await token(g, fetchImpl);
    const body = {
      message: {
        subject: message.subject,
        body: { contentType: 'HTML', content: message.html },
        toRecipients: message.to.map((address) => ({ emailAddress: { address } })),
        ...(message.replyTo ? { replyTo: [{ emailAddress: { address: message.replyTo } }] } : {}),
        attachments: (message.attachments || []).map((a) => ({
          '@odata.type': '#microsoft.graph.fileAttachment', name: a.filename, contentType: a.contentType, contentBytes: Buffer.from(a.content).toString('base64'),
        })),
      },
      saveToSentItems: false,
    };
    const resp = await fetchImpl(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(message.from)}/sendMail`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!resp.ok) throw new Error(`Graph sendMail failed (${resp.status})`);
    return { provider: 'graph' };
  },
};
