import assert from "node:assert/strict";
import test from "node:test";
import { signedInItineraryHtml } from "../lib/signed-itinerary-shell";

const MOCK_GUEST_SHELL = [
  '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"/>',
  '<script src="/_next/static/chunks/abc123.js" async=""></script></head><body>',
  '<p>Build your trip.</p></div></section><section class="mx-auto max-w-7xl px-4 py-5">',
  '<p role="status" class="py-10 text-sm text-stone-600">Loading your trip…</p></section>',
  '<script>self.__next_f.push([1,"[{\"children\":\"...\"}],false]}]} {\"guest\":true}"])</script>',
  '</body></html>',
].join("");

test("signedInItineraryHtml never injects hardcoded $Lxx lazy flight refs (prevents React #306)", () => {
  for (const lang of ["en", "es", "he"] as const) {
    const out = signedInItineraryHtml(MOCK_GUEST_SHELL, lang);
    assert.doesNotMatch(out, /\$L\d+/, `Must not inject hardcoded lazy module ID in ${lang}`);
    assert.match(out, /\[\\"\$\\",\\"a\\",null,\{\\"href\\":\\"\/itinerary\/inbox\\"/, `Must inject intrinsic anchor in ${lang}`);
    assert.match(out, /href="\/itinerary\/inbox"/);
    assert.match(out, /"guest":false/);
    assert.doesNotMatch(out, /"guest":true/);
    assert.match(out, /\/_next\/static\/chunks\/abc123\.js/);
  }
});

import { localizeFlightLabel } from "../lib/schedule-times";
import { handleTripCall } from "../lib/trip-call-route";

test("localizeFlightLabel uses Intl Spanish date order ('13 de junio', never 'junio 13')", () => {
  const es = localizeFlightLabel("Depart · New York (JFK) · June 13, 6:30 PM · Eastern Time", "es");
  assert.match(es, /13 de junio/);
  assert.doesNotMatch(es, /junio 13/);
});

test("handleTripCall returns 200 empty status for sample codes including 12345678 and sample", async () => {
  for (const code of ["sample", "demo", "preview", "12345678"]) {
    const req = new Request("https://www.whitegloveitineraries.com/api/trip-group/calls", {
      method: "POST",
      headers: { "content-type": "application/json", host: "www.whitegloveitineraries.com", origin: "https://www.whitegloveitineraries.com" },
      body: JSON.stringify({ code, action: "status" }),
    });
    const res = await handleTripCall(req as unknown as Parameters<typeof handleTripCall>[0]);
    assert.equal(res.status, 200, `Expected 200 for sample code ${code}`);
    const body = await res.json();
    assert.deepEqual(body, { ok: true, active: null, calls: [] });
  }
});
