import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { accountCookieName, getAccountData, hasAccountStorage, getCurrentAccountData, getTripItinerary, resolveBusinessOwner, saveAccountItinerary, withTrips } from "@/lib/account-store";

async function accountHasTrip(owner: string, tripId: string): Promise<boolean> {
  const data = await getAccountData(owner).catch(() => null);
  return Boolean(data && withTrips(data).trips.some((t) => t.id === tripId));
}
import { normalizeTripBudget } from "@/data/trip-budget";
import type { Itinerary } from "@/data/itinerary";
import { EMPTY_TRIP_ID_ERROR, resolveTripParam, tripIdFieldIsEmpty, tripParamIsEmpty } from "@/lib/trip-id-param";

export const dynamic = "force-dynamic";

// Read one of the signed-in traveler's itineraries. Without ?trip= it is the
// one they have open, which is what the builder asks for on load.
//
// A staff login reads and writes the business it's linked to, not its own
// (otherwise empty) account — see lib/account-store.ts's
// resolveBusinessOwner. An account with no team just resolves to itself.
export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  const account = await getCurrentAccountData(cookieStore.get(accountCookieName())?.value);
  if (!account) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const owner = await resolveBusinessOwner(account.email);
  // ?trip= sent but empty is a caller mistake, not "the open trip".
  if (tripParamIsEmpty(request.nextUrl.searchParams)) return NextResponse.json({ error: EMPTY_TRIP_ID_ERROR }, { status: 400 });
  const wanted = resolveTripParam(request.nextUrl.searchParams.get("trip"));
  const trip = await getTripItinerary(owner, wanted);
  if (wanted && !trip) return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  return NextResponse.json({
    itinerary: trip?.itinerary ?? null,
    tripId: trip?.tripId ?? null,
    tripName: trip?.tripName ?? null,
    /** Who it is for, when a Business account planned it for somebody. */
    client: trip?.client ?? "",
  });
}

// Save the traveler's itinerary into a trip — the open one unless told which.
export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as { itinerary?: Itinerary; tripId?: string } | null;
  if (!body?.itinerary) return NextResponse.json({ error: "Provide an itinerary." }, { status: 400 });
  // tripId sent but empty used to match no trip and save nothing while answering ok.
  if (tripIdFieldIsEmpty(body)) return NextResponse.json({ error: EMPTY_TRIP_ID_ERROR }, { status: 400 });
  const cookieStore = await cookies();
  const account = await getCurrentAccountData(cookieStore.get(accountCookieName())?.value);
  if (!account) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const owner = await resolveBusinessOwner(account.email);
  if (body.itinerary.budget !== undefined) body.itinerary.budget = normalizeTripBudget(body.itinerary.budget);
  // A trip id that does not exist or is not one of this account's trips
  // answers 404 so it never falls back or leaks whether another account owns it.
  body.tripId = resolveTripParam(body.tripId);
  if (body.tripId && hasAccountStorage() && !(await accountHasTrip(owner, body.tripId))) {
    return NextResponse.json({ error: "Trip not found." }, { status: 404 });
  }
  const saved = await saveAccountItinerary(owner, body.itinerary, body.tripId);
  if (!saved) return NextResponse.json({ error: "Could not save the itinerary." }, { status: 503 });
  return NextResponse.json({ ok: true });
}
