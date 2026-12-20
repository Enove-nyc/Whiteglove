/**
 * The blank itinerary, in a file of its own so the thin account core
 * (lib/account-core.ts) can migrate an old account on read without loading
 * the whole itinerary model. data/itinerary re-exports it.
 */
import type { Itinerary } from "@/data/itinerary";

export function emptyItinerary(): Itinerary {
  return { title: "My trip", travelerName: "", travelers: [], startDate: "", endDate: "", flights: [], lodging: [], activities: [], notes: "" };
}
