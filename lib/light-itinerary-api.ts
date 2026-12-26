import { accountCookieName } from "@/lib/account-session";
import { normalizeTripBudget } from "@/data/trip-budget";
import type { Itinerary } from "@/data/itinerary";
import { accountKey, dataKey, hasAccountStorage, readSessionEmail, redisPipeline } from "@/lib/account-core";
import { getCurrentAccountData, getTripItinerary, resolveBusinessOwner, saveAccountItinerary } from "@/lib/account-itinerary-core";
import { withTrips } from "@/lib/account-core";
import type { AccountData } from "@/lib/account-store";

const itineraryBodies = new Map<string, { raw: string; body: string }>();
import { cookieReader } from "@/lib/light-trip-api";
import { EMPTY_TRIP_ID_ERROR, resolveTripParam, tripIdFieldIsEmpty, tripParamIsEmpty } from "@/lib/trip-id-param";

/**
 * GET and POST /api/account/itinerary, answered by the Worker before Next
 * (free plan CPU: medians around 300 ms through Next). Same checks, status
 * codes and bodies as app/api/account/itinerary/route.ts, on the thin core.
 */
function json(data: unknown, status = 200) {
  return Response.json(data, { status });
}

export async function serveAccountItinerary(request: Request): Promise<Response> {
  const cookies = cookieReader(request.headers.get("cookie"));
  if (request.method === "GET") {
    const sessionEmail = readSessionEmail(cookies.get(accountCookieName())?.value);
    if (!sessionEmail) return json({ error: "Please log in first." }, 401);
    const normalized = sessionEmail.trim().toLowerCase();
    const loaded = await redisPipeline<string | null>([["GET", accountKey(normalized)], ["GET", dataKey(normalized)]]);
    if (!loaded?.[0]) return json({ error: "Please log in first." }, 401);
    let record: { teamOwnerEmail?: string } | null = null;
    try { record = JSON.parse(loaded[0]) as { teamOwnerEmail?: string }; } catch { record = null; }
    if (!record) return json({ error: "Please log in first." }, 401);
    const teamOwner = record.teamOwnerEmail ? record.teamOwnerEmail.trim().toLowerCase() : "";
    const owner = teamOwner && teamOwner !== normalized ? await resolveBusinessOwner(normalized) : normalized;
    const raw = owner === normalized ? (loaded[1] ?? "") : "";
    const cacheKey = normalized + "\n" + (new URL(request.url).searchParams.get("trip") ?? "");
    const hit = itineraryBodies.get(cacheKey);
    if (owner === normalized && hit && hit.raw === raw) return new Response(hit.body, { headers: { "content-type": "application/json" } });
    let data: AccountData = { route: [], favorites: [] };
    if (owner === normalized) {
      try { if (raw) data = JSON.parse(raw) as AccountData; } catch { data = { route: [], favorites: [] }; }
    } else {
      const account = await getCurrentAccountData(cookies.get(accountCookieName())?.value);
      if (!account) return json({ error: "Please log in first." }, 401);
    }
    // ?trip= sent but empty is a caller mistake, not "the open trip".
    if (tripParamIsEmpty(new URL(request.url).searchParams)) return json({ error: EMPTY_TRIP_ID_ERROR }, 400);
    const wanted = resolveTripParam(new URL(request.url).searchParams.get("trip"));
    const trip = owner === normalized ? (() => {
      const { trips, activeId } = withTrips(data);
      const found = wanted ? trips.find((item) => item.id === wanted) : (trips.find((item) => item.id === activeId) ?? trips[0]);
      return found ? { itinerary: found.itinerary, tripId: found.id, tripName: found.name, client: found.client?.trim() ?? "" } : null;
    })() : await getTripItinerary(owner, wanted);
    if (wanted && !trip) return json({ error: "Trip not found." }, 404);
    const body = JSON.stringify({
      itinerary: trip?.itinerary ?? null,
      tripId: trip?.tripId ?? null,
      tripName: trip?.tripName ?? null,
      client: trip?.client ?? "",
    });
    if (owner === normalized) {
      itineraryBodies.set(cacheKey, { raw, body });
      if (itineraryBodies.size > 40) {
        const first = itineraryBodies.keys().next().value;
        if (first) itineraryBodies.delete(first);
      }
    }
    return new Response(body, { headers: { "content-type": "application/json" } });
  }
  const body = (await request.json().catch(() => null)) as { itinerary?: Itinerary; tripId?: string } | null;
  if (!body?.itinerary) return json({ error: "Provide an itinerary." }, 400);
  if (tripIdFieldIsEmpty(body)) return json({ error: EMPTY_TRIP_ID_ERROR }, 400);
  const account = await getCurrentAccountData(cookies.get(accountCookieName())?.value);
  if (!account) return json({ error: "Please log in first." }, 401);
  const owner = await resolveBusinessOwner(account.email);
  if (body.itinerary.budget !== undefined) body.itinerary.budget = normalizeTripBudget(body.itinerary.budget);
  body.tripId = resolveTripParam(body.tripId);
  if (body.tripId && hasAccountStorage() && !(await getTripItinerary(owner, body.tripId))) {
    return json({ error: "Trip not found." }, 404);
  }
  const saved = await saveAccountItinerary(owner, body.itinerary, body.tripId);
  if (!saved) return json({ error: "Could not save the itinerary." }, 503);
  return json({ ok: true });
}
