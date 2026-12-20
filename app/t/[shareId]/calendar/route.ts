import { emptyItinerary, redactForTraveler } from "@/data/itinerary";
import { cookies } from "next/headers";
import { accountCookieName, getCurrentAccountSummary, getSharedTraveler } from "@/lib/account-store";
import { tripCalendarResponse } from "@/lib/trip-calendar";

export async function GET(_request: Request, { params }: { params: Promise<{ shareId: string }> }) {
  const { shareId } = await params;
  const viewer = await getCurrentAccountSummary((await cookies()).get(accountCookieName())?.value);
  const shared = await getSharedTraveler(shareId, viewer?.email);
  const itinerary = shared
    ? redactForTraveler({ ...emptyItinerary(), ...shared.itinerary }, shared.traveler.id, { individual: true })
    : null;
  return tripCalendarResponse(itinerary, shared?.walletKey ?? shareId);
}
