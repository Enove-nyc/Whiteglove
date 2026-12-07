import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { POST as bookFlight } from "@/app/api/flights/book/route";
import { accessToken } from "@/lib/secure-access";
import { claimFlightBooking, clearTemporaryDuffelClaims } from "@/lib/duffel-booking-attempt";

const preview = { get: (name: string) => (name === "host" ? "cursor-duffel-test-mode-safety-35d3-whiteglove.whitegloveitineraries.workers.dev" : null) };
const production = { get: (name: string) => (name === "host" ? "book.whitegloveitineraries.com" : null) };

function withoutRedis() {
  const saved = {
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  };
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  return () => {
    if (saved.url === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = saved.url;
    if (saved.token === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = saved.token;
  };
}

test("a production host with a test token and no Redis stays unavailable", async () => {
  const restore = withoutRedis();
  clearTemporaryDuffelClaims();
  try {
    assert.equal(await claimFlightBooking("off_prod", { headers: production, tokenKind: "test" }), "unavailable");
  } finally {
    restore();
  }
});

test("a non-production host with a live token and no Redis stays unavailable", async () => {
  const restore = withoutRedis();
  clearTemporaryDuffelClaims();
  try {
    assert.equal(await claimFlightBooking("off_live", { headers: preview, tokenKind: "live" }), "unavailable");
    assert.equal(await claimFlightBooking("off_live", { headers: preview, tokenKind: "test" }), "claimed");
  } finally {
    restore();
  }
});

test("a headerless claim stays unavailable", async () => {
  const restore = withoutRedis();
  clearTemporaryDuffelClaims();
  try {
    assert.equal(await claimFlightBooking("off_none"), "unavailable");
    assert.equal(await claimFlightBooking("off_blank", { headers: { get: () => null }, tokenKind: "test" }), "unavailable");
  } finally {
    restore();
  }
});

test("a non-production host with a test token uses the temporary store and rejects a second claim", async () => {
  const restore = withoutRedis();
  clearTemporaryDuffelClaims();
  try {
    assert.equal(await claimFlightBooking("off_preview", { headers: preview, tokenKind: "test" }), "claimed");
    assert.equal(await claimFlightBooking("off_preview", { headers: preview, tokenKind: "test" }), "duplicate");
    assert.equal(await claimFlightBooking("quo_preview", { headers: preview, tokenKind: "test" }), "claimed");
  } finally {
    restore();
  }
});

test("configured Upstash is used even when the temporary store would apply", async () => {
  clearTemporaryDuffelClaims();
  const restore = withoutRedis();
  await claimFlightBooking("off_redis", { headers: preview, tokenKind: "test" });
  restore();
  const previous = {
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  };
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.test.invalid";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-only";
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    calls.push(String(input));
    assert.match(String(init?.body), /white-glove:duffel:attempt:off_redis/);
    assert.match(String(init?.body), /"NX"/);
    assert.match(String(init?.body), /"EX",604800/);
    return Response.json({ result: "OK" });
  };
  try {
    assert.equal(await claimFlightBooking("off_redis", { headers: preview, tokenKind: "test" }), "claimed");
    assert.equal(calls.length, 1);
    assert.equal(calls[0], "https://redis.test.invalid");
  } finally {
    globalThis.fetch = original;
    if (previous.url === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = previous.url;
    if (previous.token === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = previous.token;
    clearTemporaryDuffelClaims();
  }
});

test("flight and stay booking both pass the host and the token kind into the claim", () => {
  const flights = readFileSync("app/api/flights/book/route.ts", "utf8");
  const stays = readFileSync("app/api/hotels/book/route.ts", "utf8");
  assert.match(flights, /claimFlightBooking\(offer\.id, \{ headers: request\.headers, tokenKind: access\.kind \}\)/);
  assert.match(stays, /claimFlightBooking\(quoteId, \{ headers: request\.headers, tokenKind: access\.kind \}\)/);
  assert.match(flights, /status: 503/);
  assert.match(stays, /Booking storage is unavailable|status: 503|status:claim === "duplicate" \? 202 : 503/);
});

test("booking on a production host with a test token and no Redis returns 503", async (t) => {
  const restore = withoutRedis();
  const previous = process.env.DUFFEL_ACCESS_TOKEN;
  process.env.DUFFEL_ACCESS_TOKEN = "duffel_test_fixture";
  t.after(() => {
    restore();
    if (previous === undefined) delete process.env.DUFFEL_ACCESS_TOKEN;
    else process.env.DUFFEL_ACCESS_TOKEN = previous;
  });
  const origin = "https://admin.whitegloveitineraries.com";
  const traveler = { firstName: "Test", lastName: "Guest", email: "test@example.com", bornOn: "1980-01-01", title: "mr", gender: "m", phone: "+15555550100" };
  let ordered = 0;
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (String(url).includes("/air/offers/")) {
      return Response.json({ data: { id: "off_admin", passengers: [{ id: "pas_one" }], total_amount: "45.00", total_currency: "GBP" } });
    }
    if (String(url).includes("/air/orders")) ordered += 1;
    throw new Error("Unexpected request " + url);
  });
  const response = await bookFlight(new NextRequest(origin + "/api/flights/book", {
    method: "POST",
    headers: { origin, host: "admin.whitegloveitineraries.com", cookie: `white_glove_admin=${accessToken("admin")}`, "content-type": "application/json" },
    body: JSON.stringify({ offerId: "off_admin", travelers: [traveler] }),
  }));
  assert.equal(response.status, 503);
  assert.match((await response.json()).message, /storage is unavailable/);
  assert.equal(ordered, 0);
});
