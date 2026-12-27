import { cookies } from "next/headers";
import { accountCookieName, readSessionEmail, getSharedItineraryByShareId } from "@/lib/account-store";
import { SAMPLE_ITINERARY, SAMPLE_TRIP_CODE } from "@/data/sample-itinerary";
import { tripCalendarResponse } from "@/lib/trip-calendar";

export async function GET(request: Request, { params }: { params: Promise<{ shareId: string }> }) {
  const { shareId } = await params;
  const itinerary = shareId === SAMPLE_TRIP_CODE ? SAMPLE_ITINERARY : (await getSharedItineraryByShareId(shareId, readSessionEmail((await cookies()).get(accountCookieName())?.value)))?.itinerary;
  const inline = new URL(request.url).searchParams.get("subscribe") === "1";
  return tripCalendarResponse(itinerary ?? null, shareId, inline);
}
