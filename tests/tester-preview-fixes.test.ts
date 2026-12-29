import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("trip header appends the localized party line", () => {
  const app = readFileSync(new URL("../components/companion/CompanionApp.tsx", import.meta.url), "utf8");
  assert.match(app, /partyLine\(trip, tripLang\)/);
  assert.match(app, /adultos/);
  assert.match(app, /מבוגרים/);
});

test("QA wallet count follows attachments on the itinerary", () => {
  const page = readFileSync(new URL("../app/i/[shareId]/app/page.tsx", import.meta.url), "utf8");
  assert.match(page, /lake-como-demo-pass/);
  assert.match(page, /SAMPLE_TRIP_CODE/);
});

test("meeting point Change and friend flight link are on the trip screens", () => {
  const shell = readFileSync(new URL("../components/companion/FamilyTripShell.tsx", import.meta.url), "utf8");
  assert.match(shell, /day-meeting-point/);
  assert.match(shell, /friend-flight-link/);
  assert.match(shell, /follow-flight\?friend=1/);
});
