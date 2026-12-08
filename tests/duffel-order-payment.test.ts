import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { flightOrderPayment, stayBookingPayment } from "@/lib/duffel-order-payment";

test("a test order pays the Duffel test balance and a live order stays a card payment", () => {
  assert.deepEqual(
    flightOrderPayment("test", { total_amount: "45.00", total_currency: "GBP" }, null),
    { type: "balance", currency: "GBP", amount: "45.00" },
  );
  assert.equal(flightOrderPayment("test", {}, { currency: "USD", amount: "1.00", threeDSecureSessionId: "3ds_live" }), null);
  for (const amount of ["0", "0.00", "-5", "45.", ".50", "1e2", "abc", "45.00.1"]) {
    assert.equal(flightOrderPayment("test", { total_amount: amount, total_currency: "GBP" }, null), null, amount);
  }
  assert.deepEqual(flightOrderPayment("test", { total_amount: "0.50", total_currency: "USD" }, null), { type: "balance", currency: "USD", amount: "0.50" });
  assert.deepEqual(
    flightOrderPayment("live", { total_amount: "45.00", total_currency: "GBP" }, {
      currency: "USD",
      amount: "50.00",
      threeDSecureSessionId: "3ds_abc",
    }),
    { type: "card", currency: "USD", amount: "50.00", three_d_secure_session_id: "3ds_abc" },
  );
  assert.equal(flightOrderPayment("live", { total_amount: "45.00", total_currency: "GBP" }, null), null);
});

test("a test stay omits payment so Duffel uses the balance, and a live stay stays a card session", () => {
  assert.equal(stayBookingPayment("test", "3ds_test"), undefined);
  assert.deepEqual(stayBookingPayment("live", "3ds_live"), { three_d_secure_session_id: "3ds_live" });
  assert.throws(() => stayBookingPayment("live", null), /card session/);
});

test("the book route asks the helper which payment to send", () => {
  const route = readFileSync("app/api/flights/book/route.ts", "utf8");
  assert.match(route, /const testBooking = access\.kind === "test"/);
  assert.match(route, /flightOrderPayment\(/);
  assert.match(route, /payments: \[payment\]/);
  assert.doesNotMatch(route, /type:\s*"card"/);
  assert.doesNotMatch(route, /type:\s*"balance"/);
});
