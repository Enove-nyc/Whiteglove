/**
 * Cloudflare Email Worker for forwarded confirmations.
 * Not routed on the live domain. Root MX stays Google Workspace.
 * When enabled later, receive on in.whitegloveitineraries.com only.
 */
import { parseInboundEml } from "./lib/inbound-eml";

export default {
  async email(message: { raw: ReadableStream; from: string; to: string }, env: { INBOUND_IMPORT_URL?: string; INBOUND_EMAIL_SECRET?: string }) {
    const raw = await new Response(message.raw).text();
    const parsed = parseInboundEml(raw);
    if (!env.INBOUND_IMPORT_URL || !env.INBOUND_EMAIL_SECRET) return;
    await fetch(env.INBOUND_IMPORT_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + env.INBOUND_EMAIL_SECRET,
      },
      body: JSON.stringify({
        from: parsed.from || message.from,
        to: parsed.to.length ? parsed.to : [message.to],
        subject: parsed.subject,
        text: parsed.text,
      }),
    });
  },
};
