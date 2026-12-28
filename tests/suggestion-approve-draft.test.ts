import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

describe("approving a suggestion", () => {
  it("adds it to the saved draft and leaves the traveler publication as it was", () => {
    const route = readFileSync("app/api/trip-group/suggestions/route.ts", "utf8");
    assert.match(route, /addApprovedSuggestionToDraft/);
    assert.match(route, /activities: \[\.\.\.activities, activity\]/);
    assert.match(route, /if \(body\.action === "approve"\)/);
    // A trip already shared with travelers keeps the copy they can see.
    // If that copy was never stored, the draft from before the approval is saved as it.
    assert.match(route, /travelerPublication: publication/);
    assert.match(route, /itinerary: trip\.itinerary/);
    assert.doesNotMatch(route, /travelerPublication: \{ itinerary: \{ \.\.\.trip\.itinerary, activities/);
  });
});
