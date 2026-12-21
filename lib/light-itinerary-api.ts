import { accountCookieName } from "@/lib/account-session";
import { normalizeTripBudget } from "@/data/trip-budget";
import type { Itinerary } from "@/data/itinerary";
import { hasAccountStorage } from "@/lib/account-core";
import { getCurrentAccountData, getTripItinerary, resolveBusinessOwner, saveAccountItinerary } from "@/lib/account-itinerary-core";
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
    const account = await getCurrentAccountData(cookies.get(accountCookieName())?.value);
    if (!account) return json({ error: "Please log in first." }, 401);
    const owner = await resolveBusinessOwner(account.email);
    // ?trip= sent but empty is a caller mistake, not "the open trip".
    if (tripParamIsEmpty(new URL(request.url).searchParams)) return json({ error: EMPTY_TRIP_ID_ERROR }, 400);
    const wanted = resolveTripParam(new URL(request.url).searchParams.get("trip"));
    const trip = await getTripItinerary(owner, wanted);
    if (wanted && !trip) return json({ error: "Trip not found." }, 404);
    return json({
      itinerary: trip?.itinerary ?? null,
      tripId: trip?.tripId ?? null,
      tripName: trip?.tripName ?? null,
      client: trip?.client ?? "",
    });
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
