import assert from "node:assert/strict";
import { it } from "node:test";
import { codeOf } from "./helpers/source";

const app = codeOf("components/companion/CompanionApp.tsx");
const shell = codeOf("components/companion/FamilyTripShell.tsx");
const family = app.slice(app.indexOf("const schedule = <FamilySchedule"), app.indexOf("  const canBack"));

it("makes protected trip pictures, weather and walking details reachable in the family schedule", () => {
  assert.match(family, /overview=\{tripPhotos\(true\)\}/);
  assert.match(app, /pictures\?\.photos\.map/);
  assert.match(shell, /day\.weather &&/);
  assert.match(shell, /day\.walk &&/);
});

it("restores family profile features without changing access rules", () => {
  assert.match(app, /profilePhoto = personalWalletKey && !travelerPreview \? <TravelerProfilePhoto/);
  assert.match(family, /profilePhoto=\{profilePhoto\}/);
  assert.match(family, /tripProfileDetails=.*planningAnswers.*guideSection/);
  assert.match(app, /!isClientViewer && trip\.tripId && d\.date &&/);
  assert.match(app, /familyChatAccess === "invite-required"/);
  assert.doesNotMatch(family, /onAssistant=/);
});

it("keeps the traveler shell and restores conditional details without adding a payment action", () => {
  assert.match(family, /<FamilyTripShell/);
  assert.match(family, /trip\.kosherTitle &&/);
  assert.match(family, /View trip balance/);
  assert.match(family, /trip\.payment\.nextDue\?\.dueDate/);
  assert.match(family, /onClick=\{\(\) => go\("pay"\)\}/);
});
