import "server-only";

import { buildDays, type Itinerary } from "@/data/itinerary";
import { coordinatesToPoint } from "@/data/route-utils";
import { allCrossings } from "@/lib/border-store";
import { borderCostForLegs } from "@/lib/border-legs";
import { readAssumptions } from "@/lib/planner-settings-store";
import { itineraryToCompanionTrip, type CompanionKosherNearby } from "@/lib/companion-trip";
import type { CompanionTrip } from "@/data/companion-demo";
import type { zmanimForDay as ZmanimForDayFn } from "@/lib/zmanim-day-calculate";

let cachedRefs: { at: number; crossings: Awaited<ReturnType<typeof allCrossings>>; assume: Awaited<ReturnType<typeof readAssumptions>> } | null = null;
async function loadRefs() {
  const now = Date.now();
  if (cachedRefs && now - cachedRefs.at < 60_000) return cachedRefs;
  const [crossings, assume] = await Promise.all([allCrossings().catch(() => []), readAssumptions()]);
  cachedRefs = { at: now, crossings, assume };
  return cachedRefs;
}

export async function buildCompanionFromItinerary(
  itin: Itinerary,
  opts: {
    today: string;
    advisorName?: string;
    tripName?: string;
    client?: string;
    tripId?: string;
    /** Whether the kosher-and-Shabbos layer is worked out and shown. Off by default. */
    kosher?: boolean;
  },
): Promise<CompanionTrip | null> {
  if (!itin.startDate || !itin.endDate) return null;

  const { crossings, assume } = await loadRefs();
  const borderCost = borderCostForLegs(crossings, opts.today, assume.borderAllowanceMins);
  const days = buildDays(itin, borderCost, assume);
  if (days.length === 0) return null;

  // Only import & compute the kosher/zmanim layer when it will actually be shown.
  const kosherOn = opts.kosher === true;
  const zmanimByDate: Record<string, ReturnType<typeof ZmanimForDayFn>> = {};
  let kosher: CompanionKosherNearby[] = [];
  if (kosherOn) {
    const [{ hechsherLabel }, { curatedKosherPlacesNear }, { zmanimRequestFor }, { zmanimForDay }] = await Promise.all([
      import("@/data/hechsherim"),
      import("@/lib/curated-kosher"),
      import("@/lib/trip-zmanim"),
      import("@/lib/zmanim-day-calculate"),
    ]);
    for (const request of zmanimRequestFor(days)) zmanimByDate[request.date] = zmanimForDay(request);
    const centerCoords =
      itin.lodging.find((l) => l.coordinates?.trim())?.coordinates ??
      itin.activities.find((a) => a.coordinates?.trim())?.coordinates;
    const center = coordinatesToPoint(centerCoords);
    kosher = center
      ? curatedKosherPlacesNear({ lat: center.lat, lng: center.lng }, 25)
          .slice(0, 6)
          .map((k) => ({
            name: k.name,
            city: k.city,
            kind: k.category,
            diet: k.diet,
            hechsher: hechsherLabel(k.hechsher),
            km: k.km,
          }))
      : [];
  }

  return itineraryToCompanionTrip(itin, days, {
    today: opts.today,
    advisorName: opts.advisorName,
    tripName: opts.tripName,
    client: opts.client,
    tripId: opts.tripId,
    kosher: kosherOn,
    layer: { zmanimByDate, kosher },
  });
}
