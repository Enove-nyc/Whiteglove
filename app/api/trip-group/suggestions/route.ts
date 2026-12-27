import type { TripRouteRequest } from "@/lib/trip-route-request";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { sameOrigin } from "@/lib/secure-access";
import { rateLimit } from "@/lib/rate-limit";
import { groupKey } from "@/lib/trip-group-identity";
import { addSuggestion, deleteSuggestion, readSuggestionDraft, readSuggestions, setSuggestionStatus, type TripSuggestion } from "@/lib/trip-parity-store";
import { familyChatMember } from "@/lib/trip-group-identity";
import { ensureRoster } from "@/lib/traveler-identity";
import { normalizeId } from "@/lib/account-core";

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
  if (body.action === "approve" || body.action === "decline") {
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!/^[A-Za-z0-9-]{8,80}$/.test(id)) return reply({ error: "That suggestion was not found.", code: "not_found" }, 404);
    const access = await resolveTripGroupAccess(request, code, { names: false });
    if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
    const ownerId = familyChatMember(access.family.ownerEmail, access.family.tripId, access.family.ownerEmail, "").id;
    const roster = await ensureRoster(access.family.ownerEmail, access.family.tripId);
    const role = roster?.members.get(access.member.id)?.role;
    const canReview = access.member.id === ownerId || role === "organizer" || role === "co-organizer";
    if (!canReview) return reply({ error: "Only someone who can edit this trip can review a suggestion.", code: "forbidden" }, 403);
    const updated = await setSuggestionStatus(access.member.group, id, body.action === "approve" ? "approved" : "declined");
    if (!updated) return reply({ error: "That suggestion was not found.", code: "not_found" }, 404);
    return reply({ suggestion: updated });
  }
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
    const all = await readSuggestions(access.member.group);
    const suggestions = all.filter((item) => item.scope !== "only-me" || item.memberId === access.member.id).map((item) => ({ ...item, scope: item.scope ?? "group", status: item.status ?? "pending" }));
    return reply({ suggestions });
  } catch { return reply({ error: "The suggestions could not be reached. Please try again.", code: "store_unavailable" }, 503); }
}

/** DELETE { code, id } or ?code=&id= → 200 { ok: true, id }. The author or the trip owner only. */
export async function DELETE(request: TripRouteRequest) {
  if (!sameOrigin(request)) return reply({ error: "Please open your trip again.", code: "bad_origin" }, 403);
  const url = new URL(request.url);
  let code = (url.searchParams.get("code") ?? "").trim();
  let id = (url.searchParams.get("id") ?? "").trim();
  const raw = await request.text();
  if (raw.length > 8000) return reply({ error: "That request is too large.", code: "too_large" }, 413);
  if (raw.trim()) {
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { return reply({ error: "That request could not be read.", code: "bad_request" }, 400); }
    if (!body || typeof body !== "object") return reply({ error: "Open a trip first.", code: "bad_request" }, 400);
    if (typeof body.code === "string" && body.code.trim()) code = body.code.trim();
    if (typeof body.id === "string" && body.id.trim()) id = body.id.trim();
  }
  if (!CODE_RE.test(code)) return reply({ error: "That trip code is not active.", code: "not_found" }, 404);
  if (!/^[A-Za-z0-9-]{8,80}$/.test(id)) return reply({ error: "That suggestion was not found.", code: "not_found" }, 404);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limited = await rateLimit(`trip-group:suggestions:write:${groupKey(code)}:${groupKey(ip)}`, { limit: 30, windowSeconds: 60 });
  if (!limited.ok) return reply({ error: "Please wait a moment before trying again.", code: "rate_limited" }, 429);
  const access = await resolveTripGroupAccess(request, code, { names: false });
  if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  try {
    const list = await readSuggestions(access.member.group);
    const item = list.find((row: TripSuggestion) => row.id === id);
    if (!item) return reply({ error: "That suggestion was not found.", code: "not_found" }, 404);
    const ownerId = familyChatMember(access.family.ownerEmail, access.family.tripId, access.family.ownerEmail, "Trip organizer").id;
    const isOwner = access.member.id === ownerId || (access.senderEmail !== "" && normalizeId(access.senderEmail) === normalizeId(access.family.ownerEmail));
    if (item.memberId !== access.member.id && !isOwner) return reply({ error: "Only the person who suggested this, or the trip owner, can remove it.", code: "forbidden" }, 403);
    await deleteSuggestion(access.member.group, id);
    return reply({ ok: true, id });
  } catch { return reply({ error: "The suggestion could not be removed. Please try again.", code: "store_unavailable" }, 503); }
}
