import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

describe("approving a suggestion", () => {
  it("adds it to the saved draft and does not write the traveler publication", () => {
    const route = readFileSync("app/api/trip-group/suggestions/route.ts", "utf8");
    assert.match(route, /addApprovedSuggestionToDraft/);
    assert.match(route, /activities: \[\.\.\.activities, activity\]/);
    assert.doesNotMatch(route, /travelerPublication/);
  });
});
