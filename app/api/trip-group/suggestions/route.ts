import type { TripRouteRequest } from "@/lib/trip-route-request";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { sameOrigin } from "@/lib/secure-access";
import { rateLimit } from "@/lib/rate-limit";
import { groupKey } from "@/lib/trip-group-identity";
import { addSuggestion, readSuggestionDraft, readSuggestions } from "@/lib/trip-parity-store";

export const dynamic = "force-dynamic";

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}

const CODE_RE = /^[A-Za-z0-9_-]{12,128}$/;

/**
 * App 2.1.19 G15, "Suggest an activity". Same access as /api/trip-group: the website account cookie,
 * a personal-code door cookie, or the app's Bearer token. Only the trip's owner and members get in.
 * - POST { code, title, dayDate?, time?, place?, note? } → 201 { id, createdAt }
 * - GET ?code=... → 200 { suggestions: [{ id, title, dayDate?, time?, place?, note?, createdAt, memberId, by? }] }, newest first
 */
export async function POST(request: TripRouteRequest) {
  if (!sameOrigin(request)) return reply({ error: "Please open your trip again.", code: "bad_origin" }, 403);
  const raw = await request.text();
  if (raw.length > 8000) return reply({ error: "That request is too large.", code: "too_large" }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return reply({ error: "That request could not be read.", code: "bad_request" }, 400); }
  if (!body || typeof body !== "object") return reply({ error: "Open a trip first.", code: "bad_request" }, 400);
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!CODE_RE.test(code)) return reply({ error: "That trip code is not active.", code: "not_found" }, 404);
  const draft = readSuggestionDraft(body);
  if (!draft) return reply({ error: "Write a title of up to 120 characters, and use a date like 2027-03-03 and a time like 14:30.", code: "bad_request" }, 400);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limited = await rateLimit(`trip-group:suggestions:write:${groupKey(code)}:${groupKey(ip)}`, { limit: 30, windowSeconds: 60 });
  if (!limited.ok) return reply({ error: "Please wait a moment before trying again.", code: "rate_limited" }, 429);
  const access = await resolveTripGroupAccess(request, code, { names: true });
  if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  try {
    const item = await addSuggestion(access.member.group, { id: access.member.id, name: access.member.name }, draft);
    return reply({ id: item.id, createdAt: item.createdAt }, 201);
  } catch { return reply({ error: "The suggestion could not be saved. Please try again.", code: "store_unavailable" }, 503); }
}

export async function GET(request: TripRouteRequest) {
  const code = (new URL(request.url).searchParams.get("code") ?? "").trim();
  if (!CODE_RE.test(code)) return reply({ error: "That trip code is not active.", code: "not_found" }, 404);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limited = await rateLimit(`trip-group:suggestions:get:${groupKey(code)}:${groupKey(ip)}`, { limit: 120, windowSeconds: 60 });
  if (!limited.ok) return reply({ error: "Please wait a moment before trying again.", code: "rate_limited" }, 429);
  const access = await resolveTripGroupAccess(request, code, { names: false });
  if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  try {
    return reply({ suggestions: await readSuggestions(access.member.group) });
  } catch { return reply({ error: "The suggestions could not be reached. Please try again.", code: "store_unavailable" }, 503); }
}
