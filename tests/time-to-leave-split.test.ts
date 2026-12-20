import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import type { Itinerary } from "@/data/itinerary";
import { maskBookingReference, renderTimeToLeaveEmail, type LeaveCandidate } from "@/lib/time-to-leave";
import { leaveLinkOrigin, leaveUnsubscribeUrl } from "@/lib/time-to-leave-unsubscribe";

const candidate = (confirmation?: string): LeaveCandidate => ({
  ownerEmail: "owner@example.com",
  tripId: "t1",
  tripTitle: "QA preview: Lake Como",
  sharePath: "/i/share123/app",
  flight: { id: "f1", from: "JFK", to: "MXP", date: "2027-06-01", departTime: "18:00", airline: "LY", flightNo: "7", ...(confirmation ? { confirmation } : {}) } as LeaveCandidate["flight"],
  recipient: { travelerId: "a", email: "alice@example.com", lang: "en" },
  departureMs: 0,
  zone: "America/New_York",
});
void (0 as unknown as Itinerary);

test("the booking reference is masked in the email, only the last 2 characters stay", () => {
  assert.equal(maskBookingReference("XR4K9T"), "\u2022\u2022\u2022\u20229T");
  const mail = renderTimeToLeaveEmail(candidate("XR4K9T"));
  assert.doesNotMatch(mail.html, /XR4K9T/);
  assert.doesNotMatch(mail.text, /XR4K9T/);
  assert.match(mail.html, /Booking reference/);
  assert.match(mail.text, /Booking reference: \u2022\u2022\u2022\u20229T/);
});

test("unsubscribe and trip links use the preview origin on a preview, and www on production", () => {
  process.env.WHITE_GLOVE_SESSION_SECRET = process.env.WHITE_GLOVE_SESSION_SECRET || "test-secret";
  const preview = "https://web-flight-option-c-whiteglove.whitegloveitineraries.workers.dev";
  assert.equal(leaveLinkOrigin(preview + "/api/cron/flight-status"), preview);
  assert.equal(leaveLinkOrigin("https://www.whitegloveitineraries.com/api/cron/flight-status"), "https://www.whitegloveitineraries.com");
  assert.equal(leaveLinkOrigin(undefined), "https://www.whitegloveitineraries.com");
  assert.ok(leaveUnsubscribeUrl("alice@example.com", "en", preview)?.startsWith(preview + "/unsubscribe/time-to-leave?token="));
  assert.ok(leaveUnsubscribeUrl("alice@example.com", "he")?.startsWith("https://www.whitegloveitineraries.com/unsubscribe/time-to-leave?token="));
  const mail = renderTimeToLeaveEmail(candidate(), 3, undefined, preview);
  assert.ok(mail.text.includes(preview + "/i/share123/app"));
  assert.ok(!mail.text.includes("https://www.whitegloveitineraries.com"));
});

test("the preview resubscribe route is off on production hosts", () => {
  const src = readFileSync("app/unsubscribe/time-to-leave/resubscribe/route.ts", "utf8");
  assert.match(src, /if \(!isPreviewHost\(url\)\) return new Response\(.*404/);
  assert.match(src, /workers\.dev/);
});

test("the Worker sets the real AsyncLocalStorage before any module can load Next", () => {
  const src = readFileSync("cloudflare-worker.ts", "utf8");
  assert.match(src, /AsyncLocalStorage \?\?= AsyncLocalStorage/);
});

test("a due light cron run sends from prepared copies and keeps the send rules", () => {
  const light = readFileSync("lib/light-cron.ts", "utf8");
  assert.match(light, /sendPreparedLeaveEmails/);
  const send = readFileSync("lib/time-to-leave-send.ts", "utf8");
  assert.match(send, /Idempotency-Key/);
  assert.match(send, /response\.status === 409/);
  assert.match(send, /List-Unsubscribe-Post/);
  assert.match(send, /time-to-leave:off:/);
  assert.doesNotMatch(send, /account-store|native-trip-zones|data\/itinerary"|lib\/email/);
  const index = readFileSync("lib/time-to-leave-index.ts", "utf8");
  assert.match(index, /prepareAccountLeaveEmails/);
});
