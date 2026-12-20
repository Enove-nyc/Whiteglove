import { NextRequest, NextResponse } from "next/server";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { sameOrigin } from "@/lib/secure-access";
import { rateLimit } from "@/lib/rate-limit";
import { groupKey } from "@/lib/trip-group-identity";
import { packingReply, readChanges, readPacking, writePacking } from "@/lib/packing-checklist-store";

export const dynamic = "force-dynamic";

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}

/**
 * POST /api/trip-group/packing — one traveler's own packing checklist on a trip, shared by the website and the app.
 * Same access as POST /api/trip-group: the website account cookie, a personal-code door cookie, or the app's Bearer token.
 * { code, action: "get" } → { items, checked, total, member }
 * { code, action: "set", changes: [{ id, checked, at }] } → the merged state (last write wins per item, by "at" in ms).
 * Shapes and error codes: docs in the app builder's server-gaps-2.0.5b.md.
 */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return reply({ error: "Please open your trip again.", code: "bad_origin" }, 403);
  const raw = await request.text();
  if (raw.length > 8000) return reply({ error: "That request is too large.", code: "too_large" }, 413);
  let body: { code?: unknown; action?: unknown; changes?: unknown };
  try { body = JSON.parse(raw); } catch { return reply({ error: "That request could not be read.", code: "bad_request" }, 400); }
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(code)) return reply({ error: "That trip code is not active.", code: "not_found" }, 404);
  const action = body.action;
  if (action !== "get" && action !== "set") return reply({ error: "Choose get or set.", code: "bad_request" }, 400);
  const changes = action === "set" ? readChanges(body.changes) : [];
  if (changes === null) return reply({ error: "Send up to 60 checklist changes with a known item id, checked and at.", code: "bad_request" }, 400);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limited = await rateLimit(`trip-group:packing:${action}:${groupKey(code)}:${groupKey(ip)}`, { limit: action === "set" ? 60 : 120, windowSeconds: 60 });
  if (!limited.ok) return reply({ error: "Please wait a moment before trying again.", code: "rate_limited" }, 429);
  const access = await resolveTripGroupAccess(request, code, { names: false });
  if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  const { member } = access;
  try {
    const state = action === "set" ? await writePacking(member.group, member.id, changes) : await readPacking(member.group, member.id);
    return reply({ ...packingReply(state), member: { id: member.id } });
  } catch { return reply({ error: "The checklist could not be reached. Please try again.", code: "store_unavailable" }, 503); }
}
