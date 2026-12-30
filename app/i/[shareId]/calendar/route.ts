import { cookies } from "next/headers";
import { accountCookieName, readSessionEmail, getSharedItineraryByShareId } from "@/lib/account-store";
import { SAMPLE_ITINERARY, SAMPLE_TRIP_CODE } from "@/data/sample-itinerary";
import { calendarFeedRetiredResponse, tripCalendarResponse } from "@/lib/trip-calendar";

export async function GET(request: Request, { params }: { params: Promise<{ shareId: string }> }) {
  const url = new URL(request.url);
  if (url.searchParams.get("subscribe") === "1") return calendarFeedRetiredResponse();
  const { shareId } = await params;
  const itinerary = shareId === SAMPLE_TRIP_CODE
    ? SAMPLE_ITINERARY
    : (await getSharedItineraryByShareId(shareId, readSessionEmail((await cookies()).get(accountCookieName())?.value)))?.itinerary;
  const itemId = url.searchParams.get("item") ?? undefined;
  return tripCalendarResponse(itinerary ?? null, shareId, { itemId });
}
