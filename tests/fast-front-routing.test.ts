import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { frontLayerOwns } from "../lib/front-layer";
import { isLightTripRequest } from "../lib/light-trip-api";
import { deriveExistingPasswordHash, deriveExistingPasswordHashWebCrypto } from "../lib/account-password-derivation";
import { deriveAccountPassword } from "../lib/account-password";
import { pbkdf2Sync } from "node:crypto";

function req(path: string, method = "GET", host = "www.whitegloveitineraries.com") {
  return { method, url: "https://" + host + path, headers: { get(name: string) { return name.toLowerCase() === "host" ? host : null; } } };
}

describe("front-layer routing", () => {
  it("owns sign-in, identity, native trip, claims and health", () => {
    assert.equal(frontLayerOwns(req("/api/account/login", "POST")), true);
    assert.equal(frontLayerOwns(req("/api/native/v1/identity/login", "POST")), true);
    assert.equal(frontLayerOwns(req("/api/native/v1/identity/me")), true);
    assert.equal(frontLayerOwns(req("/api/native/v1/trips/abc12345")), true);
    assert.equal(frontLayerOwns(req("/api/native/v1/trips/abc12345/export")), true);
    assert.equal(frontLayerOwns(req("/api/trip-identity/claim", "POST")), true);
    assert.equal(frontLayerOwns(req("/api/health")), true);
  });

  it("leaves pages and unknown APIs to Next", () => {
    assert.equal(frontLayerOwns(req("/itinerary")), false);
    assert.equal(frontLayerOwns(req("/api/account/login", "GET")), false);
    assert.equal(frontLayerOwns(req("/api/bookings")), false);
    assert.equal(frontLayerOwns(req("/api/health", "GET", "whitegloveitineraries.com")), false);
  });

  it("keeps sharing, saved bookings, ai-link and account reads on the light trip path", () => {
    assert.equal(isLightTripRequest(req("/api/trip-group/sharing", "GET")), true);
    assert.equal(isLightTripRequest(req("/api/trip-group/ai-link", "POST")), true);
    assert.equal(isLightTripRequest(req("/api/native/v1/saved-bookings")), true);
    assert.equal(isLightTripRequest(req("/api/native/v1/saved-bookings/ack", "POST")), true);
    assert.equal(isLightTripRequest(req("/api/account/me")), true);
    assert.equal(isLightTripRequest(req("/api/account/trips")), true);
    assert.equal(isLightTripRequest(req("/api/account/itinerary")), true);
  });
});

describe("password hash compatibility", () => {
  it("WebCrypto PBKDF2 matches the stored Node hash", async () => {
    const password = "correct horse battery";
    const salt = "0123456789abcdef0123456789abcdef";
    const stored = pbkdf2Sync(password, salt, 120_000, 64, "sha256").toString("hex");
    assert.equal(deriveExistingPasswordHash(password, salt), stored);
    assert.equal(await deriveExistingPasswordHashWebCrypto(password, salt), stored);
    assert.equal(await deriveAccountPassword(password, salt), stored);
  });
});

import { bookRedirect } from "../lib/front-layer";

describe("/book redirect in the front layer", () => {
  it("answers the same 308 destinations as the page, without Next", () => {
    const plain = bookRedirect(new Request("https://web-fast-front-whiteglove.whitegloveitineraries.workers.dev/book"));
    assert.equal(plain?.status, 308);
    assert.equal(plain?.headers.get("location"), "/?type=flights#search");
    const cars = bookRedirect(new Request("https://www.whitegloveitineraries.com/book?type=cars&from=JFK"));
    assert.equal(cars?.status, 308);
    assert.equal(cars?.headers.get("location"), "/find/car-rentals?from=JFK");
    const hotels = bookRedirect(new Request("https://www.whitegloveitineraries.com/book?tab=hotels"));
    assert.equal(hotels?.headers.get("location"), "/find/hotels");
    assert.equal(bookRedirect(new Request("https://www.whitegloveitineraries.com/itinerary")), null);
  });
});
