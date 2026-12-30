import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { getBookingOrigin, isPreviewBookingHost } from "@/lib/private-booking";

const headers = (host: string) => new Headers({ host });

test("www, the apex and preview workers.dev are not booking-only hosts", () => {
  for (const host of [
    "www.whitegloveitineraries.com",
    "whitegloveitineraries.com",
    "admin.whitegloveitineraries.com",
    "web-cold-start-whiteglove.whitegloveitineraries.workers.dev",
    "252b58e1-whiteglove.whitegloveitineraries.workers.dev",
  ]) {
    assert.equal(getBookingOrigin(headers(host)), null, host);
  }
  assert.equal(getBookingOrigin(headers("book.whitegloveitineraries.com")), "https://book.whitegloveitineraries.com");
});

test("only preview workers.dev hosts may open the preview booking review", () => {
  assert.equal(isPreviewBookingHost(headers("web-cold-start-whiteglove.whitegloveitineraries.workers.dev")), true);
  for (const host of ["www.whitegloveitineraries.com", "whitegloveitineraries.com", "book.whitegloveitineraries.com", "admin.whitegloveitineraries.com", "whiteglove.whitegloveitineraries.workers.dev"]) {
    assert.equal(isPreviewBookingHost(headers(host)), false, host);
  }
  const middleware = readFileSync(new URL("../middleware.ts", import.meta.url), "utf8");
  assert.match(middleware, /previewBookingPath = isPreviewBookingHost\(request\.headers\) && \(pathname === "\/private-booking\/review" \|\| pathname === "\/private-booking" \|\| pathname === "\/private-booking\/booking-terms"\)/);
});
