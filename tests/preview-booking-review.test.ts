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
