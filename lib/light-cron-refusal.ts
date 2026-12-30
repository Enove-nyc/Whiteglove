/**
 * Cron refusals, answered before Next starts.
 * A missing CRON_SECRET is 403. A wrong or missing bearer is 401.
 * An authorized request returns null so the existing cron handler can run.
 */
export async function refuseLightCron(request: Request): Promise<Response | null> {
  if (request.method !== "GET") return null;
  let path = "";
  try { path = new URL(request.url).pathname; } catch { return null; }
  if (!path.startsWith("/api/cron/")) return null;
  const headers = { "content-type": "application/json", "cache-control": "no-store" };
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response(JSON.stringify({ error: "Not configured." }), { status: 403, headers });
  const { bearerMatches } = await import("@/lib/cron-auth");
  if (!bearerMatches(request.headers.get("authorization"), secret)) {
    return new Response(JSON.stringify({ error: "Not authorized." }), { status: 401, headers });
  }
  return null;
}
