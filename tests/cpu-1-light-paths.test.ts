import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { isLightRouteTimes } from "../lib/light-route-times";
import { reviewTwinMode } from "../lib/light-booking-review";

const WWW = "https://www.whitegloveitineraries.com";

describe("CPU pass light paths", () => {
  it("answers route-times on the public host and workers.dev, not the booking host", () => {
    assert.equal(isLightRouteTimes({ method: "POST", url: `${WWW}/api/route-times`, headers: { get: () => null } }), true);
    assert.equal(isLightRouteTimes({ method: "GET", url: `${WWW}/api/route-times`, headers: { get: () => null } }), false);
    assert.equal(isLightRouteTimes({
      method: "POST",
      url: "https://web-cpu-1-whiteglove.whitegloveitineraries.workers.dev/api/route-times",
      headers: { get: (name) => name === "host" ? "web-cpu-1-whiteglove.whitegloveitineraries.workers.dev" : null },
    }), true);
    assert.equal(isLightRouteTimes({
      method: "POST",
      url: "https://book.whitegloveitineraries.com/api/route-times",
      headers: { get: (name) => name === "host" ? "book.whitegloveitineraries.com" : null },
    }), false);
  });

  it("picks the review twin from the token selected for this host", () => {
    const previous = process.env.DUFFEL_ACCESS_TOKEN;
    const previousTest = process.env.DUFFEL_TEST_ACCESS_TOKEN;
    const previousMode = process.env.DUFFEL_MODE;
    try {
      delete process.env.DUFFEL_ACCESS_TOKEN;
      delete process.env.DUFFEL_TEST_ACCESS_TOKEN;
      delete process.env.DUFFEL_MODE;
      const preview = new Request("https://web-cpu-1-whiteglove.whitegloveitineraries.workers.dev/private-booking/review", {
        headers: { host: "web-cpu-1-whiteglove.whitegloveitineraries.workers.dev" },
      });
      assert.equal(reviewTwinMode(preview), "unavailable");
    } finally {
      if (previous === undefined) delete process.env.DUFFEL_ACCESS_TOKEN;
      else process.env.DUFFEL_ACCESS_TOKEN = previous;
      if (previousTest === undefined) delete process.env.DUFFEL_TEST_ACCESS_TOKEN;
      else process.env.DUFFEL_TEST_ACCESS_TOKEN = previousTest;
      if (previousMode === undefined) delete process.env.DUFFEL_MODE;
      else process.env.DUFFEL_MODE = previousMode;
    }
  });

  it("the Worker entry serves prerendered pages, route-times and the booking review before Next", () => {
    const entry = readFileSync("cloudflare-entry.ts", "utf8");
    const prerender = entry.indexOf("servePrerendered");
    const routeTimes = entry.indexOf("serveLightRouteTimes");
    const review = entry.indexOf("serveLightBookingReview");
    const next = entry.lastIndexOf("await loadSiteWorker()");
    assert.ok(prerender > 0 && prerender < next);
    assert.ok(routeTimes > 0 && routeTimes < next);
    assert.ok(review > 0 && review < next);
    assert.match(readFileSync("middleware.ts", "utf8"), /review-twin/);
    assert.equal(readFileSync("app/private-booking/review-twin/[mode]/page.tsx", "utf8").includes("FlightReview"), true);
  });
});
