import { emptyItinerary, redactForTraveler } from "@/data/itinerary";
import { cookies } from "next/headers";
import { accountCookieName, getCurrentAccountSummary, getSharedTraveler } from "@/lib/account-store";
import { calendarFeedRetiredResponse, tripCalendarResponse } from "@/lib/trip-calendar";

export async function GET(request: Request, { params }: { params: Promise<{ shareId: string }> }) {
  const url = new URL(request.url);
  if (url.searchParams.get("subscribe") === "1") return calendarFeedRetiredResponse();
  const { shareId } = await params;
  const viewer = await getCurrentAccountSummary((await cookies()).get(accountCookieName())?.value);
  const shared = await getSharedTraveler(shareId, viewer?.email);
  const itinerary = shared
    ? redactForTraveler({ ...emptyItinerary(), ...shared.itinerary }, shared.traveler.id, { individual: true })
    : null;
  const itemId = url.searchParams.get("item") ?? undefined;
  return tripCalendarResponse(itinerary, shared?.walletKey ?? shareId, { itemId });
}
