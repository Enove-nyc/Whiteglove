import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/private-booking/assistant/route";
import { DUFFEL_API_ORIGIN, DUFFEL_API_VERSION } from "@/lib/duffel-api";
import { BOOKING_COOKIE, BOOKING_HOST, BOOKING_ORIGIN, bookingSignature } from "@/lib/private-booking";

test("assistant component client keys use the shared Duffel API version", async (t) => {
  for (const [key, value] of Object.entries({
    DUFFEL_ACCESS_TOKEN: "duffel_test_fixture",
    PRIVATE_BOOKING_SIGNING_SECRET: "test-only-private-booking-signing-key",
    // An opened booking host alone no longer reaches Duffel (#523): use the owner's session.
    PRIVATE_BOOKING_PASSWORD: "owner-booking-password",
    PRIVATE_BOOKING_PUBLIC: undefined,
  })) {
    const previous = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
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
    headers: {
      origin: BOOKING_ORIGIN,
      host: BOOKING_HOST,
      cookie: `${BOOKING_COOKIE}=${await ownerCookie("owner-booking-password")}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ receipt }),
  }));

  assert.equal(response.status, 200);
  assert.equal(sentVersion, DUFFEL_API_VERSION);
  assert.equal((await response.json()).clientKey, "client_key_fixture");
});

const PREVIEW_HOST = "preview-whiteglove.example.workers.dev";
const PREVIEW_ORIGIN = `https://${PREVIEW_HOST}`;
const SIGNING_SECRET = "test-only-private-booking-signing-key";
const PREVIEW_PASSWORD = "preview-booking-password";

function useEnv(t: { after(fn: () => void): void }, values: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(values)) {
    const previous = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
}

async function signedReceipt() {
  const userId = "icu_fixture";
  const expires = String(Math.floor(Date.now() / 1000) + 3600);
  const signature = await bookingSignature(`assistant:${userId}.${expires}`);
  assert.ok(signature);
  return `${userId}.${expires}.${signature}`;
}

async function ownerCookie(password: string) {
  const expires = String(Math.floor(Date.now() / 1000) + 3600);
  const signature = await bookingSignature(`access:${expires}:${password}`);
  assert.ok(signature);
  return `${expires}.${signature}`;
}

function previewRequest(receipt: string, cookie: string) {
  return new NextRequest(`${PREVIEW_ORIGIN}/api/private-booking/assistant`, {
    method: "POST",
    headers: {
      origin: PREVIEW_ORIGIN,
      host: PREVIEW_HOST,
      cookie: `${BOOKING_COOKIE}=${cookie}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ receipt }),
  });
}

test("a preview host requests the client key with the Duffel test token", async (t) => {
  const testToken = "duffel_test_previewfixture";
  useEnv(t, {
    PRIVATE_BOOKING_PREVIEW_HOST: PREVIEW_HOST,
    PRIVATE_BOOKING_PASSWORD: PREVIEW_PASSWORD,
    PRIVATE_BOOKING_SIGNING_SECRET: SIGNING_SECRET,
    DUFFEL_TEST_ACCESS_TOKEN: testToken,
    DUFFEL_ACCESS_TOKEN: "duffel_live_notforpreview",
  });
  let authorization: string | null = null;
  t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
    assert.equal(url, `${DUFFEL_API_ORIGIN}/identity/component_client_keys`);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("Duffel-Version"), DUFFEL_API_VERSION);
    authorization = headers.get("Authorization");
    return Response.json({ data: { component_client_key: "preview_client_key" } });
  });
  const response = await POST(previewRequest(await signedReceipt(), await ownerCookie(PREVIEW_PASSWORD)));
  assert.equal(response.status, 200);
  assert.equal(authorization, `Bearer ${testToken}`);
  assert.equal((await response.json()).clientKey, "preview_client_key");
});

test("a preview host with only a live Duffel token is refused before any Duffel call", async (t) => {
  useEnv(t, {
    PRIVATE_BOOKING_PREVIEW_HOST: PREVIEW_HOST,
    PRIVATE_BOOKING_PASSWORD: PREVIEW_PASSWORD,
    PRIVATE_BOOKING_SIGNING_SECRET: SIGNING_SECRET,
    DUFFEL_ACCESS_TOKEN: "duffel_live_fixture",
    DUFFEL_TEST_ACCESS_TOKEN: undefined,
  });
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls += 1;
    throw new Error("Duffel must not be called");
  });
  const response = await POST(previewRequest(await signedReceipt(), await ownerCookie(PREVIEW_PASSWORD)));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).message, "Booking support is unavailable.");
  assert.equal(calls, 0);
});
