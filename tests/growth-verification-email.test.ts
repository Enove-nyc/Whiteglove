import assert from "node:assert/strict";
import { test } from "node:test";
import { sendVerificationEmail } from "../lib/email";

test("verification email includes clear onboarding, text alternative and unchanged code expiry", async t => {
  const previous = process.env.ITINERARIES_RESEND_API_KEY;
  process.env.ITINERARIES_RESEND_API_KEY = "test-only";
  t.after(() => { if (previous === undefined) delete process.env.ITINERARIES_RESEND_API_KEY; else process.env.ITINERARIES_RESEND_API_KEY = previous; });
  let message: { subject?: string; html?: string; text?: string; from?: string } | undefined;
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    message = JSON.parse(String(init.body));
    return Response.json({ id: "fictional-message" });
  });
  assert.equal(await sendVerificationEmail("fictional@example.test", "123456"), true);
  assert.match(message?.subject ?? "", /Verify.*White Glove Itineraries/);
  assert.match(message?.html ?? "", /123456/);
  assert.match(message?.text ?? "", /30 minutes/);
  assert.match(message?.text ?? "", /build or copy an itinerary/);
  assert.match(message?.from ?? "", /@whitegloveitineraries\.com/);
});
