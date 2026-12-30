/**
 * Preview-only Lake Como QA trip. Built from the published sample week.
 * No real personal data: the travelers are the same QA names the preview
 * identity seed already uses.
 */
import { SAMPLE_ITINERARY } from "./sample-itinerary";
import type { Itinerary } from "./itinerary";

export const QA_LAKE_COMO_TRIP_ID = "qa-trip-1";
export const QA_LAKE_COMO_TITLE = "QA preview: Lake Como";

export function qaLakeComoItinerary(): Itinerary {
  return {
    ...SAMPLE_ITINERARY,
    title: QA_LAKE_COMO_TITLE,
    travelers: [
      { id: "t1", name: "Dina Preview", email: "qa-traveler@example.com", hasOwnAccess: true },
      { id: "t2", name: "Moshe Preview" },
    ],
  };
}
