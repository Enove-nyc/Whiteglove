import type { TripRouteRequest } from "@/lib/trip-route-request";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { sameOrigin } from "@/lib/secure-access";
import { rateLimit } from "@/lib/rate-limit";
import { groupKey } from "@/lib/trip-group-identity";
import { getAccountData, withTrips } from "@/lib/account-core";
import type { Itinerary } from "@/data/itinerary";
import { hideDay, isIsoDate, readHiddenDays, restoreDay } from "@/lib/trip-parity-store";

export const dynamic = "force-dynamic";

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}

/**
 * A day is empty, as the app decides it (isEmptyDay): no item dated that day, and no stay that
 * checks in or checks out that day. The traveler's own phone-only Quick Add items are not on the server.
 */
/** Same dates as eachDate in data/itinerary.ts, without loading that module (airports, planner assumptions). */
function eachDate(startDate: string, endDate: string): string[] {
  const start = Date.parse(startDate + "T00:00:00Z");
  const end = Date.parse(endDate + "T00:00:00Z");
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return [];
  const out: string[] = [];
  const dayMs = 24 * 60 * 60 * 1000;
  for (let t = start; t <= end && out.length < 400; t += dayMs) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

export function dayIsEmpty(itin: Pick<Itinerary, "flights" | "lodging" | "activities">, day: string): boolean {
  if ((itin.flights ?? []).some((f) => f.date === day)) return false;
  if ((itin.activities ?? []).some((a) => a.date === day)) return false;
  if ((itin.lodging ?? []).some((l) => l.checkIn === day || l.checkOut === day)) return false;
  return true;
}

/**
 * App 2.1.19 F-056, remove an empty day with Undo. Same access as /api/trip-group.
 * The hidden days are kept per traveler, like the packing list, so one traveler's choice never changes another's view.
 * - POST { code, action: "removeEmpty", day } → 200 { ok: true, hiddenDays }
 * - POST { code, action: "restore", day } → 200 { ok: true, hiddenDays }
 * - POST { code, action: "get" } → 200 { ok: true, hiddenDays } (so a client can sync its view)
 * day is YYYY-MM-DD.
 */
export async function POST(request: TripRouteRequest) {
  if (!sameOrigin(request)) return reply({ error: "Please open your trip again.", code: "bad_origin" }, 403);
  const raw = await request.text();
  if (raw.length > 4000) return reply({ error: "That request is too large.", code: "too_large" }, 413);
  let body: { code?: unknown; action?: unknown; day?: unknown };
  try { body = JSON.parse(raw); } catch { return reply({ error: "That request could not be read.", code: "bad_request" }, 400); }
  if (!body || typeof body !== "object") return reply({ error: "Open a trip first.", code: "bad_request" }, 400);
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(code)) return reply({ error: "That trip code is not active.", code: "not_found" }, 404);
  const action = body.action;
  if (action !== "removeEmpty" && action !== "restore" && action !== "get") return reply({ error: "Choose removeEmpty or restore.", code: "bad_request" }, 400);
  const day = typeof body.day === "string" ? body.day.trim() : "";
  if (action !== "get" && !isIsoDate(day)) return reply({ error: "Send the day as YYYY-MM-DD.", code: "bad_request" }, 400);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limited = await rateLimit(`trip-group:days:${action === "get" ? "get" : "write"}:${groupKey(code)}:${groupKey(ip)}`, { limit: action === "get" ? 120 : 60, windowSeconds: 60 });
  if (!limited.ok) return reply({ error: "Please wait a moment before trying again.", code: "rate_limited" }, 429);
  const access = await resolveTripGroupAccess(request, code, { names: false });
  if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  const { group, id } = access.member;
  try {
    if (action === "get") return reply({ ok: true, hiddenDays: await readHiddenDays(group, id) });
    if (action === "restore") {
      await restoreDay(group, id, day);
      return reply({ ok: true, hiddenDays: await readHiddenDays(group, id) });
    }
    const { ownerEmail, tripId } = access.family;
    const trip = withTrips(await getAccountData(ownerEmail)).trips.find((t) => t.id === tripId);
    if (!trip) return reply({ error: "That trip code is not active.", code: "not_found" }, 404);
    const itin = trip.itinerary;
    const dates = eachDate(itin.startDate, itin.endDate).slice(0, 60);
    if (!dates.includes(day)) return reply({ error: "That day is not part of this trip.", code: "not_found" }, 404);
    if (!dayIsEmpty(itin, day)) return reply({ error: "That day has plans, so it stays.", code: "day_not_empty" }, 409);
    const hidden = await readHiddenDays(group, id);
    if (!hidden.includes(day) && dates.filter((d) => !hidden.includes(d)).length <= 1) {
      return reply({ error: "At least one day stays on the trip.", code: "last_day" }, 409);
    }
    await hideDay(group, id, day);
    return reply({ ok: true, hiddenDays: await readHiddenDays(group, id) });
  } catch { return reply({ error: "The trip could not be reached. Please try again.", code: "store_unavailable" }, 503); }
}
