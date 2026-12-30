import assert from "node:assert/strict";
import test from "node:test";
import { passengerReadback, readbackLang, READBACK_COPY } from "../lib/passenger-readback";

test("read-back keeps the full name and birth date sent to the airline", () => {
  const rows = passengerReadback([
    { firstName: "Ada", lastName: "Lovelace", bornOn: "12/10/1815", passportNumber: "X123" },
    { firstName: "Alan", lastName: "Turing", bornOn: "06/23/1912", passportNumber: "" },
  ]);
  assert.deepEqual(rows[0], { fullName: "Ada Lovelace", bornOn: "12/10/1815", passportName: "Ada Lovelace" });
  assert.deepEqual(rows[1], { fullName: "Alan Turing", bornOn: "06/23/1912", passportName: null });
});

test("read-back copy exists in English, Spanish and Hebrew", () => {
  assert.equal(readbackLang("he-IL"), "he");
  assert.equal(readbackLang("es"), "es");
  assert.equal(READBACK_COPY.he.confirm.length > 0, true);
  assert.equal(READBACK_COPY.es.edit.length > 0, true);
});

test("payment stays disabled until the name confirmation is ticked", async () => {
  const fs = await import("node:fs");
  const source = fs.readFileSync(new URL("../components/DuffelFlightCheckout.tsx", import.meta.url), "utf8");
  const review = fs.readFileSync(new URL("../components/FlightReview.tsx", import.meta.url), "utf8");
  assert.match(source, /disabled=\{!confirmed \|\| !namesConfirmed \|\| loading\}/);
  assert.match(source, /passengerReadback/);
  assert.match(review, /lazy\(\(\) => import\("@\/components\/DuffelFlightCheckout"\)\)/);
  assert.doesNotMatch(review, /@duffel\/components/);
});
