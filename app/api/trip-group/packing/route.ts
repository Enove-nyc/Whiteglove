import type { TripRouteRequest } from "@/lib/trip-route-request";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { sameOrigin } from "@/lib/secure-access";
import { rateLimit } from "@/lib/rate-limit";
import { groupKey } from "@/lib/trip-group-identity";
import {
  addCustomPacking,
  deleteCustomPacking,
  packingReply,
  readChanges,
  readCustomPacking,
  readPacking,
  renameCustomPacking,
  toggleCustomPacking,
  writePacking,
} from "@/lib/packing-checklist-store";

export const dynamic = "force-dynamic";

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}

const ACTIONS = new Set(["get", "set", "add-custom", "rename-custom", "toggle-custom", "delete-custom"]);

/**
 * POST /api/trip-group/packing — one traveler's own packing checklist on a trip, shared by the website and the app.
 * Same access as POST /api/trip-group: the website account cookie, a personal-code door cookie, or the app's Bearer token.
 * - { code, action: "get" } → { items, checked, total, customItems, member }
 * - { code, action: "set", changes: [{ id, checked, at }] } → merged starter state + customItems
 * - { code, action: "add-custom", label, id?, updatedAt? }
 * - { code, action: "rename-custom", id, label, updatedAt? }
 * - { code, action: "toggle-custom", id, checked, updatedAt? }
 * - { code, action: "delete-custom", id, updatedAt? }
 */
export async function POST(request: TripRouteRequest) {
  if (!sameOrigin(request)) return reply({ error: "Please open your trip again.", code: "bad_origin" }, 403);
  const raw = await request.text();
  if (raw.length > 8000) return reply({ error: "That request is too large.", code: "too_large" }, 413);
  let body: { code?: unknown; action?: unknown; changes?: unknown; id?: unknown; label?: unknown; checked?: unknown; updatedAt?: unknown };
  try { body = JSON.parse(raw); } catch { return reply({ error: "That request could not be read.", code: "bad_request" }, 400); }
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(code)) return reply({ error: "That trip code is not active.", code: "not_found" }, 404);
  const action = typeof body.action === "string" ? body.action : "";
  if (!ACTIONS.has(action)) return reply({ error: "Choose a valid packing action.", code: "bad_request" }, 400);
  const changes = action === "set" ? readChanges(body.changes) : [];
  if (changes === null) return reply({ error: "Send up to 60 checklist changes with a known item id, checked and at.", code: "bad_request" }, 400);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const isRead = action === "get";
  const limited = await rateLimit(`trip-group:packing:${isRead ? "get" : "write"}:${groupKey(code)}:${groupKey(ip)}`, { limit: isRead ? 120 : 60, windowSeconds: 60 });
  if (!limited.ok) return reply({ error: "Please wait a moment before trying again.", code: "rate_limited" }, 429);
  const access = await resolveTripGroupAccess(request, code, { names: false });
  if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  const { member } = access;
  try {
    if (action === "get") {
      const [state, customItems] = await Promise.all([readPacking(member.group, member.id), readCustomPacking(member.group, member.id)]);
      return reply({ ...packingReply(state, customItems), member: { id: member.id } });
    }
    if (action === "set") {
      const [state, customItems] = await Promise.all([writePacking(member.group, member.id, changes), readCustomPacking(member.group, member.id)]);
      return reply({ ...packingReply(state, customItems), member: { id: member.id } });
    }
    const result = action === "add-custom"
      ? await addCustomPacking(member.group, member.id, body.label, { id: body.id, updatedAt: body.updatedAt })
      : action === "rename-custom"
        ? await renameCustomPacking(member.group, member.id, body.id, body.label, body.updatedAt)
        : action === "toggle-custom"
          ? await toggleCustomPacking(member.group, member.id, body.id, body.checked, body.updatedAt)
          : await deleteCustomPacking(member.group, member.id, body.id, body.updatedAt);
    if (!result.ok) return reply({ error: result.error, code: result.code }, result.status);
    const state = await readPacking(member.group, member.id);
    return reply({ ...packingReply(state, result.customItems), ...(result.item ? { item: result.item } : {}), member: { id: member.id } });
  } catch { return reply({ error: "The checklist could not be reached. Please try again.", code: "store_unavailable" }, 503); }
}
