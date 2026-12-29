import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { getBookingOrigin, isPreviewBookingHost } from "@/lib/private-booking";

const headers = (host: string) => new Headers({ host });

test("the preview workers.dev alias can serve the booking review", () => {
  const host = "web-cold-start-whiteglove.whitegloveitineraries.workers.dev";
  assert.equal(getBookingOrigin(headers(host)), `https://${host}`);
  assert.equal(isPreviewBookingHost(headers(host)), true);
});

test("production hosts cannot use the preview booking review or mock", () => {
  for (const host of ["book.whitegloveitineraries.com", "www.whitegloveitineraries.com", "whiteglove.whitegloveitineraries.workers.dev"]) {
    assert.equal(isPreviewBookingHost(headers(host)), false, host);
  }
  assert.equal(getBookingOrigin(headers("www.whitegloveitineraries.com")), null);
  assert.equal(getBookingOrigin(headers("whiteglove.whitegloveitineraries.workers.dev")), null);
  const review = readFileSync(new URL("../app/private-booking/(booking)/review/page.tsx", import.meta.url), "utf8");
  assert.match(review, /mock === "1" && isPreviewBookingHost/);
});

import { inspectConfiguredDuffelToken } from "@/lib/duffel-token";

test("production book and www hosts never select the no-test-token wording", () => {
  for (const host of ["book.whitegloveitineraries.com", "www.whitegloveitineraries.com"]) {
    const view = inspectConfiguredDuffelToken(headers(host));
    assert.equal(view.testOnly, false, host);
  }
  const banner = readFileSync(new URL("../components/DuffelModeBanner.tsx", import.meta.url), "utf8");
  assert.match(banner, /label === "UNAVAILABLE" && mode\.testOnly/);
  assert.match(banner, /No test token is selected for this page\. The live token is not used\./);
});

test("the wallet endpoint is reachable on a preview booking host and stays closed on production booking", async () => {
  const source = readFileSync(new URL("../middleware.ts", import.meta.url), "utf8");
  assert.match(source, /previewWallet = pathname === "\/api\/wallet\/google" && isPreviewBookingHost/);
  assert.equal(isPreviewBookingHost(headers("book.whitegloveitineraries.com")), false);
  assert.equal(isPreviewBookingHost(headers("www.whitegloveitineraries.com")), false);
});
