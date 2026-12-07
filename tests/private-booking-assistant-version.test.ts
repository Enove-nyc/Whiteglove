import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/private-booking/assistant/route";
import { DUFFEL_API_ORIGIN, DUFFEL_API_VERSION } from "@/lib/duffel-api";
import { BOOKING_HOST, BOOKING_ORIGIN, bookingSignature } from "@/lib/private-booking";

test("assistant component client keys use the shared Duffel API version", async (t) => {
  for (const [key, value] of Object.entries({
    DUFFEL_ACCESS_TOKEN: "duffel_test_fixture",
    PRIVATE_BOOKING_SIGNING_SECRET: "test-only-private-booking-signing-key",
    PRIVATE_BOOKING_PUBLIC: "true",
  })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }

  assert.equal(DUFFEL_API_VERSION, "v2");
  const userId = "icu_fixture";
  const expires = String(Math.floor(Date.now() / 1000) + 3600);
  const signature = await bookingSignature(`assistant:${userId}.${expires}`);
  assert.ok(signature);
  const receipt = `${userId}.${expires}.${signature}`;

  let sentVersion: string | null = null;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    assert.equal(url, `${DUFFEL_API_ORIGIN}/identity/component_client_keys`);
    sentVersion = new Headers(init?.headers).get("Duffel-Version");
    assert.equal(sentVersion, DUFFEL_API_VERSION);
    assert.notEqual(sentVersion, "v1");
    return Response.json({ data: { component_client_key: "client_key_fixture" } });
  });

  const response = await POST(new NextRequest(`${BOOKING_ORIGIN}/api/private-booking/assistant`, {
    method: "POST",
    headers: { origin: BOOKING_ORIGIN, host: BOOKING_HOST, "content-type": "application/json" },
    body: JSON.stringify({ receipt }),
  }));

  assert.equal(response.status, 200);
  assert.equal(sentVersion, DUFFEL_API_VERSION);
  assert.equal((await response.json()).clientKey, "client_key_fixture");
});
