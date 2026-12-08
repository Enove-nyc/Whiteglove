import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { POST as bookFlight } from "@/app/api/flights/book/route";
import { POST as bookStay } from "@/app/api/hotels/book/route";
import { signCheckoutPrice } from "@/lib/duffel-checkout-price";
import { testBookingDiagnostic, testDiagnosticFields } from "@/lib/duffel-book-diagnostic";
import { accessToken } from "@/lib/secure-access";
import { claimFlightBooking, clearTemporaryDuffelClaims, expireTemporaryDuffelClaim, temporaryDuffelClaimCount } from "@/lib/duffel-booking-attempt";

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

test("Redis configured but failing stays unavailable and does not use memory", async () => {
  clearTemporaryDuffelClaims();
  const previous = {
    url: process.env.UPSTASH_REDIS_REST_URL,
    token: process.env.UPSTASH_REDIS_REST_TOKEN,
  };
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.test.invalid";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-only";
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("redis down"); };
  try {
    assert.equal(await claimFlightBooking("off_down", { headers: preview, tokenKind: "test" }), "unavailable");
    assert.equal(await claimFlightBooking("off_down", { headers: preview, tokenKind: "test" }), "unavailable");
    assert.equal(temporaryDuffelClaimCount(), 0);
  } finally {
    globalThis.fetch = original;
    if (previous.url === undefined) delete process.env.UPSTASH_REDIS_REST_URL;
    else process.env.UPSTASH_REDIS_REST_URL = previous.url;
    if (previous.token === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN;
    else process.env.UPSTASH_REDIS_REST_TOKEN = previous.token;
    clearTemporaryDuffelClaims();
  }
});

test("an expired temporary claim is pruned and can be claimed again", async () => {
  const restore = withoutRedis();
  clearTemporaryDuffelClaims();
  try {
    assert.equal(await claimFlightBooking("off_old", { headers: preview, tokenKind: "test" }), "claimed");
    assert.equal(await claimFlightBooking("off_keep", { headers: preview, tokenKind: "test" }), "claimed");
    expireTemporaryDuffelClaim("off_old");
    assert.equal(await claimFlightBooking("off_new", { headers: preview, tokenKind: "test" }), "claimed");
    assert.equal(temporaryDuffelClaimCount(), 2);
    assert.equal(await claimFlightBooking("off_old", { headers: preview, tokenKind: "test" }), "claimed");
  } finally {
    restore();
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

test("a test Duffel 4xx is not booked, and a live 4xx stays the confirmation response", async (t) => {
  const previous = {
    token: process.env.DUFFEL_ACCESS_TOKEN,
    url: process.env.UPSTASH_REDIS_REST_URL,
    redis: process.env.UPSTASH_REDIS_REST_TOKEN,
    secret: process.env.PRIVATE_BOOKING_SIGNING_SECRET,
  };
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.test.invalid";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-only";
  process.env.PRIVATE_BOOKING_SIGNING_SECRET = "test-only-private-booking-signing-key";
  t.after(() => {
    for (const [key, value] of [
      ["DUFFEL_ACCESS_TOKEN", previous.token],
      ["UPSTASH_REDIS_REST_URL", previous.url],
      ["UPSTASH_REDIS_REST_TOKEN", previous.redis],
      ["PRIVATE_BOOKING_SIGNING_SECRET", previous.secret],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const origin = "https://admin.whitegloveitineraries.com";
  const traveler = { firstName: "Test", lastName: "Guest", email: "test@example.com", bornOn: "1980-01-01", title: "mr", gender: "m", phone: "+15555550100" };
  const duffelError = { errors: [{ code: "validation_error", type: "validation_error", message: "do not copy this traveler note", title: "Invalid" }] };
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const target = String(url);
    if (target.includes("redis.test")) return Response.json({ result: "OK" });
    if (target.includes("/air/offers/")) {
      return Response.json({ data: { id: "off_diag", passengers: [{ id: "pas_one" }], total_amount: "45.00", total_currency: "GBP" } });
    }
    if (target.includes("/air/orders")) return Response.json(duffelError, { status: 422 });
    return new Response("ok");
  });
  const headers = { origin, host: "admin.whitegloveitineraries.com", cookie: `white_glove_admin=${accessToken("admin")}`, "content-type": "application/json" };
  process.env.DUFFEL_ACCESS_TOKEN = "duffel_test_fixture";
  const testResponse = await bookFlight(new NextRequest(origin + "/api/flights/book", {
    method: "POST", headers, body: JSON.stringify({ offerId: "off_diag", travelers: [traveler] }),
  }));
  const testBody = await testResponse.json();
  assert.equal(testResponse.status, 409);
  assert.equal(testBody.status, "not_booked");
  assert.deepEqual(testBody.diagnostic, { cause: "duffel-error", duffelStatus: 422, duffelError: { code: "validation_error", type: "validation_error" } });
  assert.equal(JSON.stringify(testBody).includes("traveler note"), false);

  process.env.DUFFEL_ACCESS_TOKEN = "duffel_live_fixture";
  const priceToken = await signCheckoutPrice({
    offerId: "off_diag", amount: "45.00", currency: "GBP", baseAmount: "45.00", baseCurrency: "GBP",
    expires: Date.now() + 60_000, paymentCardId: "tcd_fixture",
  });
  const liveResponse = await bookFlight(new NextRequest(origin + "/api/flights/book", {
    method: "POST", headers, body: JSON.stringify({ offerId: "off_diag", travelers: [traveler], threeDSecureSessionId: "3ds_fixture", priceToken }),
  }));
  const liveBody = await liveResponse.json();
  assert.equal(liveResponse.status, 202);
  assert.equal(liveBody.status, "pending");
  assert.equal(Object.hasOwn(liveBody, "diagnostic"), false);
  assert.equal(JSON.stringify(liveBody), JSON.stringify({ status: "pending", message: liveBody.message, offerId: "off_diag", requestId: liveBody.requestId }));
  assert.equal(JSON.stringify(liveBody).includes("validation_error"), false);
  assert.deepEqual(testDiagnosticFields("live", testBookingDiagnostic("duffel-error", 422, duffelError)), {});
});

test("a test stay 4xx is not booked and carries only the Duffel codes", async (t) => {
  const previous = process.env.DUFFEL_ACCESS_TOKEN;
  process.env.DUFFEL_ACCESS_TOKEN = "duffel_test_fixture";
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.test.invalid";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-only";
  t.after(() => {
    if (previous === undefined) delete process.env.DUFFEL_ACCESS_TOKEN;
    else process.env.DUFFEL_ACCESS_TOKEN = previous;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });
  const origin = "https://admin.whitegloveitineraries.com";
  t.mock.method(globalThis, "fetch", async (url: string) => {
    const target = String(url);
    if (target.includes("redis.test")) return Response.json({ result: "OK" });
    if (target.includes("/stays/quotes/")) {
      return Response.json({ data: { id: "quo_diag", total_amount: "200", total_currency: "USD", accommodation: { rooms: [{ rates: [{ id: "rat_diag", payment_type: "pay_now", available_payment_methods: [["balance"]] }] }] }, guests: [{}] } });
    }
    if (target.includes("/stays/bookings")) {
      return Response.json({ errors: [{ code: "insufficient_balance", type: "validation_error", message: "hidden balance text" }] }, { status: 422 });
    }
    return new Response("ok");
  });
  const response = await bookStay(new NextRequest(origin + "/api/hotels/book", {
    method: "POST",
    headers: { origin, host: "admin.whitegloveitineraries.com", cookie: `white_glove_admin=${accessToken("admin")}`, "content-type": "application/json" },
    body: JSON.stringify({ quoteId: "quo_diag", total: "USD 200", guests: [{ given_name: "Test", family_name: "Guest" }], email: "test@example.com", phone: "+15555550100" }),
  }));
  const body = await response.json();
  assert.equal(response.status, 409);
  assert.equal(body.status, "not_booked");
  assert.deepEqual(body.diagnostic, { cause: "duffel-error", duffelStatus: 422, duffelError: { code: "insufficient_balance", type: "validation_error" } });
  assert.equal(JSON.stringify(body).includes("hidden balance"), false);
});

test("an expired offer is a test diagnostic and a live response has none", async (t) => {
  const previous = {
    token: process.env.DUFFEL_ACCESS_TOKEN,
    secret: process.env.PRIVATE_BOOKING_SIGNING_SECRET,
  };
  process.env.PRIVATE_BOOKING_SIGNING_SECRET = "test-only-private-booking-signing-key";
  t.after(() => {
    if (previous.token === undefined) delete process.env.DUFFEL_ACCESS_TOKEN;
    else process.env.DUFFEL_ACCESS_TOKEN = previous.token;
    if (previous.secret === undefined) delete process.env.PRIVATE_BOOKING_SIGNING_SECRET;
    else process.env.PRIVATE_BOOKING_SIGNING_SECRET = previous.secret;
  });
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (String(url).includes("/air/offers/")) return new Response("gone", { status: 404 });
    return new Response("ok");
  });
  const origin = "https://admin.whitegloveitineraries.com";
  const traveler = { firstName: "Test", lastName: "Guest", email: "test@example.com", bornOn: "1980-01-01", title: "mr", gender: "m", phone: "+15555550100" };
  const headers = { origin, host: "admin.whitegloveitineraries.com", cookie: `white_glove_admin=${accessToken("admin")}`, "content-type": "application/json" };
  process.env.DUFFEL_ACCESS_TOKEN = "duffel_test_fixture";
  const testResponse = await bookFlight(new NextRequest(origin + "/api/flights/book", {
    method: "POST", headers, body: JSON.stringify({ offerId: "off_gone", travelers: [traveler] }),
  }));
  const testBody = await testResponse.json();
  assert.equal(testResponse.status, 409);
  assert.deepEqual(testBody.diagnostic, { cause: "offer_expired", duffelStatus: 404 });
  process.env.DUFFEL_ACCESS_TOKEN = "duffel_live_fixture";
  const priceToken = await signCheckoutPrice({
    offerId: "off_gone", amount: "45.00", currency: "GBP", baseAmount: "45.00", baseCurrency: "GBP",
    expires: Date.now() + 60_000, paymentCardId: "tcd_fixture",
  });
  const liveResponse = await bookFlight(new NextRequest(origin + "/api/flights/book", {
    method: "POST", headers, body: JSON.stringify({ offerId: "off_gone", travelers: [traveler], threeDSecureSessionId: "3ds_fixture", priceToken }),
  }));
  const liveBody = await liveResponse.json();
  assert.equal(liveResponse.status, 409);
  assert.equal(Object.hasOwn(liveBody, "diagnostic"), false);
  assert.equal(JSON.stringify(liveBody), JSON.stringify({ message: "This flight is no longer available. Please search again for a current price." }));
});
