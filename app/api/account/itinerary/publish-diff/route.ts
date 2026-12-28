import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { accountCookieName, getCurrentAccountData } from "@/lib/account-store";
import type { Itinerary } from "@/data/itinerary";

export const dynamic = "force-dynamic";

type Change = { itemId: string; kind: "activity" | "flight" | "stay"; field: string; label: string; before: string | null; after: string | null; affected: string[] };

function diff(published: Itinerary | undefined, draft: Itinerary): Change[] {
  const changes: Change[] = [];
  const beforeActs = new Map((published?.activities ?? []).map((item) => [item.id, item]));
  for (const item of draft.activities ?? []) {
    const was = beforeActs.get(item.id);
    if (!was) {
      changes.push({ itemId: item.id, kind: "activity", field: "added", label: item.name, before: null, after: item.name, affected: ["traveler"] });
      continue;
    }
    if ((was.startTime ?? "") !== (item.startTime ?? "")) {
      changes.push({ itemId: item.id, kind: "activity", field: "startTime", label: item.name, before: was.startTime ?? null, after: item.startTime ?? null, affected: ["traveler"] });
    }
    if (was.name !== item.name) changes.push({ itemId: item.id, kind: "activity", field: "name", label: item.name, before: was.name, after: item.name, affected: ["traveler"] });
    if (was.date !== item.date) changes.push({ itemId: item.id, kind: "activity", field: "date", label: item.name, before: was.date, after: item.date, affected: ["traveler"] });
  }
  const beforeFlights = new Map((published?.flights ?? []).map((item) => [item.id, item]));
  for (const item of draft.flights ?? []) {
    const was = beforeFlights.get(item.id);
    const label = [item.airline, item.flightNo].filter(Boolean).join(" ") || `${item.from} → ${item.to}`;
    if (!was) {
      changes.push({ itemId: item.id, kind: "flight", field: "added", label, before: null, after: label, affected: ["traveler"] });
      continue;
    }
    if ((was.departTime ?? "") !== (item.departTime ?? "")) changes.push({ itemId: item.id, kind: "flight", field: "departTime", label, before: was.departTime ?? null, after: item.departTime ?? null, affected: ["traveler"] });
    if ((was.arriveTime ?? "") !== (item.arriveTime ?? "")) changes.push({ itemId: item.id, kind: "flight", field: "arriveTime", label, before: was.arriveTime ?? null, after: item.arriveTime ?? null, affected: ["traveler"] });
  }
  const beforeStays = new Map((published?.lodging ?? []).map((item) => [item.id, item]));
  for (const item of draft.lodging ?? []) {
    const was = beforeStays.get(item.id);
    if (!was) {
      changes.push({ itemId: item.id, kind: "stay", field: "added", label: item.name, before: null, after: item.name, affected: ["traveler"] });
      continue;
    }
    if (was.name !== item.name) changes.push({ itemId: item.id, kind: "stay", field: "name", label: item.name, before: was.name, after: item.name, affected: ["traveler"] });
    if ((was.checkInTime ?? null) !== (item.checkInTime ?? null)) changes.push({ itemId: item.id, kind: "stay", field: "checkInTime", label: item.name, before: was.checkInTime ?? null, after: item.checkInTime ?? null, affected: ["traveler"] });
  }
  return changes;
}

export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  const account = await getCurrentAccountData(cookieStore.get(accountCookieName())?.value);
  if (!account) return NextResponse.json({ error: "Please log in first." }, { status: 401 });
  const tripId = (request.nextUrl.searchParams.get("tripId") ?? "").trim();
  const trips = account.data.trips ?? [];
  const trip = trips.find((item) => item.id === tripId) ?? (tripId ? undefined : trips.find((item) => item.id === account.data.activeTripId) ?? trips[0]);
  if (!trip) return NextResponse.json({ error: "That trip was not found." }, { status: 404 });
  const publication = trip.travelerPublication;
  const changes = publication ? diff(publication.itinerary, trip.itinerary) : [];
  return NextResponse.json({
    tripId: trip.id,
    savedAt: trip.updatedAt ?? trip.itinerary.updatedAt ?? null,
    publishedAt: publication?.updatedAt ?? null,
    unpublishedCount: changes.length,
    firstInviteWillPublish: !publication,
    changes,
  }, { headers: { "Cache-Control": "private, no-store" } });
}
