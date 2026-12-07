import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  formatDuffelSmokeReport,
  guardDuffelSmokeToken,
  pickSmokeOffer,
  redactDuffelSecrets,
  runDuffelTestSmoke,
  smokeDepartureDate,
  smokeOrderBody,
} from "@/lib/duffel-smoke";

const TEST_TOKEN = "duffel_test_sample";
const LIVE_TOKEN = "duffel_live_not_for_tests";

test("the smoke guard refuses anything that is not a test token, before describing the secret", () => {
  for (const raw of [undefined, "", "   ", "DUFFEL_ACCESS_TOKEN", "duffel_test_", "not-a-token", LIVE_TOKEN, `  ${LIVE_TOKEN}  `]) {
    const result = guardDuffelSmokeToken(raw);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.stopped, "refused");
      assert.doesNotMatch(result.reason, /duffel_live_not_for_tests/);
      assert.doesNotMatch(result.reason, new RegExp(LIVE_TOKEN));
    }
  }
  assert.equal(guardDuffelSmokeToken(LIVE_TOKEN).ok, false);
  const refusedLive = guardDuffelSmokeToken(LIVE_TOKEN);
  if (!refusedLive.ok) assert.match(refusedLive.reason, /live Duffel token/);
  assert.deepEqual(guardDuffelSmokeToken(TEST_TOKEN), { ok: true, token: TEST_TOKEN });
});

test("a live token never reaches fetch", async () => {
  let called = false;
  const report = await runDuffelTestSmoke(LIVE_TOKEN, {
    fetch: async () => {
      called = true;
      throw new Error("Duffel must not be called");
    },
  });
  assert.equal(called, false);
  assert.equal(report.stopped, "refused");
  assert.doesNotMatch(JSON.stringify(report), new RegExp(LIVE_TOKEN));
});

test("the smoke script reads only the test token variable", () => {
  const source = readFileSync("scripts/duffel-test-smoke.ts", "utf8");
  assert.match(source, /process\.env\.DUFFEL_TEST_ACCESS_TOKEN/);
  assert.doesNotMatch(source, /DUFFEL_ACCESS_TOKEN/);
  assert.doesNotMatch(source, /process\.argv/);
  assert.doesNotMatch(readFileSync("lib/duffel-smoke.ts", "utf8"), /process\.env/);
});

test("search then price then one balance order, using the priced amount", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const report = await runDuffelTestSmoke(TEST_TOKEN, {
    now: () => new Date("2026-12-07T15:00:00Z"),
    fetch: async (url, init) => {
      calls.push({ url, init });
      assert.equal(new Headers(init?.headers).get("authorization"), `Bearer ${TEST_TOKEN}`);
      if (url.endsWith("/air/offer_requests")) {
        const body = JSON.parse(String(init?.body));
        assert.equal(body.data.slices[0].departure_date, "2027-01-21");
        return Response.json({
          data: {
            offers: [
              { id: "off_docs", total_amount: "9.00", total_currency: "GBP", passenger_identity_documents_required: true, passengers: [{ id: "pas_docs" }] },
              { id: "off_1", total_amount: "10.00", total_currency: "GBP", passengers: [{ id: "pas_1" }] },
            ],
          },
        }, { status: 201, headers: { "x-request-id": "req_search" } });
      }
      if (url.endsWith("/air/offers/off_1")) {
        return Response.json({
          data: { id: "off_1", total_amount: "12.50", total_currency: "GBP", passengers: [{ id: "pas_1" }] },
        }, { status: 200, headers: { "x-request-id": "req_price" } });
      }
      assert.equal(url.endsWith("/air/orders"), true);
      const body = JSON.parse(String(init?.body));
      assert.equal(body.data.payments[0].type, "balance");
      assert.equal(body.data.payments[0].amount, "12.50");
      assert.equal(body.data.payments[0].currency, "GBP");
      assert.equal(body.data.passengers[0].id, "pas_1");
      assert.equal(body.data.passengers[0].identity_documents, undefined);
      assert.ok(new Headers(init?.headers).get("idempotency-key"));
      return Response.json({
        data: { id: "ord_1", booking_reference: "ABCDEF", payment_status: { awaiting_payment: false } },
      }, { status: 201, headers: { "x-request-id": "req_book" } });
    },
  });
  assert.equal(calls.length, 3);
  assert.deepEqual(report, {
    ok: true,
    stopped: "confirmed",
    bookingReference: "ABCDEF",
    orderId: "ord_1",
    amount: "12.50",
    currency: "GBP",
    offerId: "off_1",
    requestId: "req_book",
  });
  assert.doesNotMatch(formatDuffelSmokeReport(report), new RegExp(TEST_TOKEN));
});

test("a failed price check does not book, and a pending order is not retried", async () => {
  let orders = 0;
  const failed = await runDuffelTestSmoke(TEST_TOKEN, {
    fetch: async (url) => {
      if (url.endsWith("/air/orders")) orders += 1;
      if (url.endsWith("/air/offer_requests")) {
        return Response.json({ data: { offers: [{ id: "off_1", total_amount: "10.00", total_currency: "GBP", passengers: [{ id: "pas_1" }] }] } }, { status: 201 });
      }
      return Response.json({ errors: [{ code: "expired", title: "Offer expired" }] }, { status: 422, headers: { "x-request-id": "req_price" } });
    },
  });
  assert.equal(orders, 0);
  assert.equal(failed.stopped, "failed");
  if (failed.stopped === "failed") assert.equal(failed.step, "price");

  let books = 0;
  const pending = await runDuffelTestSmoke(TEST_TOKEN, {
    fetch: async (url) => {
      if (url.endsWith("/air/offer_requests")) {
        return Response.json({ data: { offers: [{ id: "off_1", total_amount: "10.00", total_currency: "GBP", passengers: [{ id: "pas_1" }] }] } }, { status: 201 });
      }
      if (url.includes("/air/offers/")) {
        return Response.json({ data: { id: "off_1", total_amount: "10.00", total_currency: "GBP", passengers: [{ id: "pas_1" }] } }, { status: 200 });
      }
      books += 1;
      return Response.json({ data: { id: "ord_pending" } }, { status: 202, headers: { "x-request-id": "req_pending" } });
    },
  });
  assert.equal(books, 1);
  assert.equal(pending.stopped, "pending");
  assert.match(formatDuffelSmokeReport(pending), /Do not run the smoke test again/);
});

test("an unfinished order request is pending, and secrets in text are struck out", async () => {
  const pending = await runDuffelTestSmoke(TEST_TOKEN, {
    fetch: async (url) => {
      if (url.endsWith("/air/offer_requests")) {
        return Response.json({ data: { offers: [{ id: "off_1", total_amount: "10.00", total_currency: "GBP", passengers: [{ id: "pas_1" }] }] } }, { status: 201 });
      }
      if (url.includes("/air/offers/")) {
        return Response.json({ data: { id: "off_1", total_amount: "10.00", total_currency: "GBP", passengers: [{ id: "pas_1" }] } }, { status: 200 });
      }
      throw new Error("timed out");
    },
  });
  assert.equal(pending.stopped, "pending");

  const printed = formatDuffelSmokeReport({
    ok: false,
    stopped: "failed",
    step: "search",
    reason: "saw duffel_live_secretvalue and duffel_test_secretvalue",
  });
  assert.equal(printed.includes("secretvalue"), false);
  assert.match(printed, /\[redacted\]/);
  assert.equal(redactDuffelSecrets("duffel_live_abc"), "[redacted]");
});

test("offer picking and the order body stay on the simple test fare", () => {
  assert.equal(smokeDepartureDate(new Date("2026-12-07T00:30:00Z")), "2027-01-21");
  const picked = pickSmokeOffer([
    { id: "off_docs", total_amount: "1.00", total_currency: "USD", passenger_identity_documents_required: true, passengers: [{ id: "pas_docs" }] },
    { id: "off_simple", total_amount: "2.00", total_currency: "USD", passengers: [{ id: "pas_simple" }] },
  ]);
  assert.equal(picked?.id, "off_simple");
  const plain = smokeOrderBody(picked!);
  assert.equal((plain?.data as { passengers: Array<{ identity_documents?: unknown }> }).passengers[0].identity_documents, undefined);
  const documented = smokeOrderBody({
    id: "off_docs",
    total_amount: "1.00",
    total_currency: "USD",
    passenger_identity_documents_required: true,
    passengers: [{ id: "pas_docs" }],
  });
  const documents = (documented?.data as { passengers: Array<{ identity_documents?: Array<{ type: string }> }> }).passengers[0].identity_documents;
  assert.equal(documents?.[0].type, "passport");
});
