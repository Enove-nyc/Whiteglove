import assert from "node:assert/strict";
import { test } from "node:test";
import { canUseDuffelOnBookingHost } from "@/lib/duffel-public";
import {
  BOOKING_COOKIE, BOOKING_HOST, bookingGuestPassOrigin, createBookingSession, createGuestPass, getBookingOrigin, hasBookingAccess,
} from "@/lib/private-booking";

const PREVIEW = "release-golive-test-whiteglove.example.workers.dev";

function setEnv(t: { after(fn: () => void): void }, settings: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(settings)) {
    const original = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
  }
}

test("a preview takes guest passes only when it is named AND opted in; the real host always does", async (t) => {
  setEnv(t, {
    PRIVATE_BOOKING_PASSWORD: "test-preview-owner-password",
    PRIVATE_BOOKING_SIGNING_SECRET: "test-preview-signing-secret-0123456789",
    PRIVATE_BOOKING_PREVIEW_HOST: PREVIEW,
    PRIVATE_BOOKING_PREVIEW_GUEST_PASSES: undefined,
    PRIVATE_BOOKING_PUBLIC: undefined,
    WGI_DUFFEL_PUBLIC_BOOKING: undefined,
    UPSTASH_REDIS_REST_URL: "https://redis.example.com",
    UPSTASH_REDIS_REST_TOKEN: "test-local-only",
  });
  const store = new Map<string, string>();
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const [command, arg, value] = JSON.parse(String(init.body));
    if (command === "GET") return Response.json({ result: store.get(arg) ?? null });
    if (command === "SET") { store.set(arg, value); return Response.json({ result: "OK" }); }
    return Response.json({ result: 0 });
  });
  const previewHeaders = new Headers({ host: PREVIEW });
  const bookingHeaders = new Headers({ host: BOOKING_HOST });
  const req = (headers: Headers, value: string) => ({ headers, cookies: { get: (n: string) => n === BOOKING_COOKIE ? { value } : undefined } });

  assert.equal(bookingGuestPassOrigin(null), false);
  assert.equal(bookingGuestPassOrigin(getBookingOrigin(bookingHeaders)), true);
  assert.equal(bookingGuestPassOrigin(getBookingOrigin(previewHeaders)), false);

  const guest = await createGuestPass(3600);
  // Not opted in: the preview refuses a guest pass, as before.
  assert.equal(await createBookingSession(previewHeaders, guest.password), null);
  // The real host still accepts it.
  const onBooking = await createBookingSession(bookingHeaders, guest.password);
  assert.ok(onBooking);
  assert.equal(await hasBookingAccess(req(previewHeaders, onBooking.value)), false);
  assert.equal(await canUseDuffelOnBookingHost(req(previewHeaders, onBooking.value)), false);

  // Opted in: the preview accepts it and may use Duffel's test mode.
  process.env.PRIVATE_BOOKING_PREVIEW_GUEST_PASSES = "true";
  const onPreview = await createBookingSession(previewHeaders, guest.password);
  assert.ok(onPreview);
  assert.equal(await hasBookingAccess(req(previewHeaders, onPreview.value)), true);
  assert.equal(await canUseDuffelOnBookingHost(req(previewHeaders, onPreview.value)), true);
  // A host that is neither the booking host nor the named preview is never opened.
  const other = new Headers({ host: "www.whitegloveitineraries.com" });
  assert.equal(await createBookingSession(other, guest.password), null);
  assert.equal(await hasBookingAccess(req(other, onPreview.value)), false);
  // No session on the preview: Duffel refused.
  assert.equal(await canUseDuffelOnBookingHost(req(previewHeaders, "")), false);
});
