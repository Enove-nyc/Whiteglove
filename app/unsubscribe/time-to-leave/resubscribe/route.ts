import { readLeaveUnsubscribeToken, resubscribeLeaveEmails } from "@/lib/time-to-leave-unsubscribe";

/**
 * Preview-only: turns time-to-leave emails back on for the address named by a
 * valid unsubscribe token, so QA can restore the test address after an
 * unsubscribe check. On production hosts it answers 404 and changes nothing.
 */

function isPreviewHost(url: URL): boolean {
  return url.hostname.endsWith(".workers.dev") || url.hostname === "localhost" || url.hostname === "127.0.0.1";
}

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const headers = { "content-type": "application/json", "cache-control": "no-store" };
  if (!isPreviewHost(url)) return new Response(JSON.stringify({ error: "Not found." }), { status: 404, headers });
  const email = readLeaveUnsubscribeToken(url.searchParams.get("token"));
  if (!email) return new Response(JSON.stringify({ error: "This link is not valid." }), { status: 400, headers });
  const ok = await resubscribeLeaveEmails(email).catch(() => false);
  if (!ok) return new Response(JSON.stringify({ error: "Could not save." }), { status: 503, headers });
  return new Response(JSON.stringify({ ok: true, resubscribed: true }), { status: 200, headers });
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
