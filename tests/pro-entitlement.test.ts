import assert from "node:assert/strict";
import { describe, it, beforeEach, afterEach } from "node:test";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { forgetWgiConfig } from "@/lib/wgi-config";
import { getProAccounts, isPro, isProEmail, proFeatureConfig } from "@/lib/pro";
import {
  AERODATABOX_ATTRIBUTION,
  claimAdbBudgetUnit,
  fetchProFlightStatus,
  proFlightAlertsConfigured,
  renderProFlightAlertEmailText,
  renderProFlightAlertPushBody,
  resetProAdbBudgetMemory,
  runProFlightStatusSweep,
  sparseFlightRecheckMs,
} from "@/lib/pro-flight-alerts";
import {
  aeroDataBoxApiKey,
  claimAeroDataBoxUnits,
  fetchSharedAeroDataBoxFlight,
} from "@/lib/aerodatabox-budget";
import {
  buildPartnerLinkForWatch,
  evaluatePriceDrop,
  listPriceWatches,
  resetPriceWatchesMemory,
  runProPriceDropSweep,
  savePriceWatches,
} from "@/lib/pro-price-alerts";
import {
  canAcceptProTestBalancePay,
  createProTestPaymentIntent,
  proStripeTestConfig,
} from "@/lib/pro-balance-pay";
import {
  proAviasalesSearchUrl,
  proTravelpayoutsConfigured,
  searchProTravelpayoutsFlights,
} from "@/lib/pro-travelpayouts";
import {
  fetchProDuffelRulesQuote,
  proDuffelRulesConfigured,
  proDuffelTestToken,
} from "@/lib/pro-duffel-rules";
import {
  geocodePlacePro,
  proGeminiPaidConfigured,
  proGeocoderConfigured,
  resolveProGemini,
} from "@/lib/pro-paid-hooks";
import { createAccountSession } from "@/lib/account-session";
import { signToken, verifyToken } from "@/lib/identity-crypto";
import { GET as proStatusGET } from "@/app/api/pro/status/route";
import { POST as proFlightCheckPOST } from "@/app/api/pro/flight-alerts/check/route";
import { GET as proPriceGET, POST as proPricePOST, DELETE as proPriceDELETE } from "@/app/api/pro/price-alerts/route";
import { GET as proTpGET } from "@/app/api/pro/travelpayouts/flights/route";
import { POST as duffelRulesPOST } from "@/app/api/private-booking/duffel-rules/route";

const PRO_EMAIL = "owner@example.com";
const OTHER_EMAIL = "traveler@example.com";

const origWgiConfig = process.env.WGI_CONFIG;

function setWgiConfig(obj?: Record<string, string>) {
  if (!obj) delete process.env.WGI_CONFIG;
  else process.env.WGI_CONFIG = JSON.stringify(obj);
  forgetWgiConfig();
}

function authedReq(url: string, email: string | null, init?: { method?: string; body?: unknown; host?: string }) {
  const headers = new Headers();
  if (init?.host) headers.set("host", init.host);
  if (email) {
    const signed = createAccountSession(email);
    if (signed) headers.set("cookie", `white_glove_account=${signed}`);
  }
  if (init?.body !== undefined) headers.set("content-type", "application/json");
  return new NextRequest(url, {
    method: init?.method ?? "GET",
    headers,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
}

describe("Pro entitlement and WGI_CONFIG gating", () => {
  beforeEach(() => {
    setWgiConfig(undefined);
    resetProAdbBudgetMemory();
    resetPriceWatchesMemory();
  });

  afterEach(() => {
    if (origWgiConfig === undefined) delete process.env.WGI_CONFIG;
    else process.env.WGI_CONFIG = origWgiConfig;
    forgetWgiConfig();
  });

  it("parses PRO_ACCOUNTS from WGI_CONFIG and checks isPro strictly", () => {
    assert.equal(getProAccounts().size, 0);
    assert.equal(isProEmail(PRO_EMAIL), false);
    assert.equal(isPro({ accountEmail: PRO_EMAIL }), false);

    setWgiConfig({ PRO_ACCOUNTS: "Owner@Example.com, second@example.com" });
    assert.equal(isProEmail(PRO_EMAIL), true);
    assert.equal(isProEmail("second@example.com"), true);
    assert.equal(isProEmail(OTHER_EMAIL), false);
    assert.equal(isPro({ accountEmail: PRO_EMAIL }), true);
    assert.equal(isPro({ accountEmail: OTHER_EMAIL, pro: true }), false);

    setWgiConfig({ PRO_ACCOUNTS: JSON.stringify([PRO_EMAIL]) });
    assert.equal(isProEmail(PRO_EMAIL), true);
    assert.equal(isProEmail("second@example.com"), false);
  });

  it("keeps every paid adapter OFF when WGI_CONFIG is empty", async () => {
    const cfg = proFeatureConfig();
    assert.equal(cfg.flightAlerts, false);
    assert.equal(cfg.balancePayTestMode, false);
    assert.equal(cfg.travelpayouts, false);
    assert.equal(cfg.duffelRulesTestMode, false);
    assert.equal(cfg.geminiPaidTier, false);
    assert.equal(cfg.paidGeocoder, false);

    assert.equal(proFlightAlertsConfigured(), false);
    assert.deepEqual(await fetchProFlightStatus("f1", "LY 7", "2027-06-01"), { ok: false, reason: "unconfigured" });
    assert.deepEqual(await runProFlightStatusSweep(), { checked: 0, alerted: 0, budgetExhausted: false });

    assert.equal(proStripeTestConfig(), null);
    assert.equal(canAcceptProTestBalancePay(PRO_EMAIL), false);

    assert.equal(proTravelpayoutsConfigured(), false);
    assert.equal(proAviasalesSearchUrl({ origin: "JFK", destination: "TLV", departDate: "2027-06-01" }), null);
    assert.deepEqual(
      await searchProTravelpayoutsFlights({ origin: "JFK", destination: "TLV", departDate: "2027-06-01" }),
      { ok: false, reason: "unconfigured" },
    );
    assert.deepEqual(await runProPriceDropSweep(), { checked: 0, alerts: [] });

    assert.equal(proDuffelRulesConfigured(), false);
    assert.deepEqual(await fetchProDuffelRulesQuote({ offerId: "off_1234" }), { ok: false, reason: "unconfigured" });

    assert.equal(proGeminiPaidConfigured(), false);
    assert.equal(resolveProGemini(PRO_EMAIL), null);
    assert.equal(proGeocoderConfigured(), false);
    assert.equal(await geocodePlacePro("Rome", PRO_EMAIL), null);
  });

  it("rejects live Stripe and live Duffel keys (strict test mode only)", () => {
    setWgiConfig({
      PRO_ACCOUNTS: PRO_EMAIL,
      PRO_STRIPE_TEST_SECRET_KEY: "sk_live_not_allowed",
      PRO_STRIPE_TEST_PUBLISHABLE_KEY: "pk_live_not_allowed",
      PRO_DUFFEL_TEST_TOKEN: "duffel_live_not_allowed",
    });
    assert.equal(proStripeTestConfig(), null);
    assert.equal(canAcceptProTestBalancePay(PRO_EMAIL), false);
    assert.equal(proDuffelTestToken(), null);
    assert.equal(proDuffelRulesConfigured(), false);

    setWgiConfig({
      PRO_ACCOUNTS: PRO_EMAIL,
      PRO_STRIPE_TEST_SECRET_KEY: "sk_test_123",
      PRO_STRIPE_TEST_PUBLISHABLE_KEY: "pk_test_123",
      PRO_DUFFEL_TEST_TOKEN: "duffel_test_123",
    });
    assert.equal(canAcceptProTestBalancePay(PRO_EMAIL), true);
    assert.equal(canAcceptProTestBalancePay(OTHER_EMAIL), false);
    assert.equal(proDuffelRulesConfigured(), true);
  });

  it("returns 404 on every Pro endpoint for signed-out and non-Pro accounts", async () => {
    setWgiConfig({ PRO_ACCOUNTS: PRO_EMAIL });

    const endpoints: (() => Promise<Response>)[] = [
      () => proStatusGET(authedReq("https://www.whitegloveitineraries.com/api/pro/status", null)),
      () => proStatusGET(authedReq("https://www.whitegloveitineraries.com/api/pro/status", OTHER_EMAIL)),
      () => proFlightCheckPOST(authedReq("https://www.whitegloveitineraries.com/api/pro/flight-alerts/check", OTHER_EMAIL, { method: "POST", body: { flightNumber: "LY 7", date: "2027-06-01" } })),
      () => proPriceGET(authedReq("https://www.whitegloveitineraries.com/api/pro/price-alerts", OTHER_EMAIL)),
      () => proPricePOST(authedReq("https://www.whitegloveitineraries.com/api/pro/price-alerts", OTHER_EMAIL, { method: "POST", body: { tripId: "t1", kind: "hotel", destination: "Rome", departDate: "2027-06-01", baselinePrice: 300 } })),
      () => proTpGET(authedReq("https://www.whitegloveitineraries.com/api/pro/travelpayouts/flights?origin=JFK&destination=TLV&departDate=2027-06-01", OTHER_EMAIL)),
      () => duffelRulesPOST(authedReq("https://book.whitegloveitineraries.com/api/private-booking/duffel-rules", OTHER_EMAIL, { method: "POST", host: "book.whitegloveitineraries.com", body: { offerId: "off_1234" } })),
      // Even a Pro user gets 404 for Duffel rules on www.* (Duffel stays on book.* only)
      () => duffelRulesPOST(authedReq("https://www.whitegloveitineraries.com/api/private-booking/duffel-rules", PRO_EMAIL, { method: "POST", host: "www.whitegloveitineraries.com", body: { offerId: "off_1234" } })),
    ];

    for (const call of endpoints) {
      const res = await call();
      assert.equal(res.status, 404);
    }

    // Pro user gets 200 on /api/pro/status
    const okRes = await proStatusGET(authedReq("https://www.whitegloveitineraries.com/api/pro/status", PRO_EMAIL));
    assert.equal(okRes.status, 200);
    const body = (await okRes.json()) as { pro: boolean };
    assert.equal(body.pro, true);
  });

  it("carries the pro claim in signed wgia1 tokens while staying backward-compatible", async () => {
    const exp = Math.floor(Date.now() / 1000) + 900;
    const proTok = await signToken("wgia1", { f: "fam1", g: "grp1", m: "mem1", e: exp, pro: true });
    const legacyTok = await signToken("wgia1", { f: "fam2", g: "grp2", m: "mem2", e: exp });

    const p1 = await verifyToken<{ f: string; pro?: boolean }>("wgia1", proTok);
    const p2 = await verifyToken<{ f: string; pro?: boolean }>("wgia1", legacyTok);
    assert.equal(p1?.pro, true);
    assert.equal(p2?.pro, undefined);
  });

  it("enforces AeroDataBox 70% warning, 85% hard stop, fail-closed storage, shared cache, ladder and attribution", async () => {
    // Key precedence: existing AERODATABOX_API_KEY binding first, fallback to WGI_CONFIG.PRO_AERODATABOX_API_KEY
    assert.equal(aeroDataBoxApiKey({ AERODATABOX_API_KEY: "prod-key", WGI_CONFIG: JSON.stringify({ PRO_AERODATABOX_API_KEY: "fallback-key" }) }), "prod-key");
    assert.equal(aeroDataBoxApiKey({ WGI_CONFIG: JSON.stringify({ PRO_AERODATABOX_API_KEY: "fallback-key" }) }), "fallback-key");

    // 70% warn (14/20) and 85% stop (17/20) with 2 units per call
    setWgiConfig({ PRO_ACCOUNTS: PRO_EMAIL, PRO_AERODATABOX_API_KEY: "test-key", PRO_AERODATABOX_MONTHLY_BUDGET: "20" });
    const now = new Date("2027-06-15T12:00:00Z");
    const warnings: string[] = [];
    for (let i = 0; i < 6; i++) {
      const c = await claimAeroDataBoxUnits(2, { now, onWarn: (m) => warnings.push(m) });
      assert.equal(c.allowed, true);
      assert.equal(c.warning, false);
    }
    // 7th call = 14/20 = 70% -> allowed with warning
    const at70 = await claimAeroDataBoxUnits(2, { now, onWarn: (m) => warnings.push(m) });
    assert.equal(at70.allowed, true);
    assert.equal(at70.warning, true);
    assert.equal(warnings.length, 1);
    // 8th call = 16/20 = 80% -> still allowed with warning
    const at80 = await claimAeroDataBoxUnits(2, { now, onWarn: (m) => warnings.push(m) });
    assert.equal(at80.allowed, true);
    // 9th call would be 18/20 > 17 (85% stop) -> stopped!
    const at85 = await claimAeroDataBoxUnits(2, { now, onWarn: (m) => warnings.push(m) });
    assert.equal(at85.allowed, false);
    assert.equal(at85.reason, "budget-exhausted");
    const blocked = await fetchProFlightStatus("f1", "LY 7", "2027-06-16", { now });
    assert.deepEqual(blocked, { ok: false, reason: "budget-exhausted" });

    // Fail closed when Redis storage fails
    const failClosed = await claimAeroDataBoxUnits(2, {
      env: { UPSTASH_REDIS_REST_URL: "https://fake.upstash.io", UPSTASH_REDIS_REST_TOKEN: "tok" },
      fetchImpl: (async () => { throw new Error("network down"); }) as typeof fetch,
      now,
    });
    assert.equal(failClosed.allowed, false);
    assert.equal(failClosed.reason, "storage-error");

    // Shared cache across planner lookup & Pro alerts: 1 upstream call, 2nd call hits cache (0 units)
    resetProAdbBudgetMemory();
    setWgiConfig({ PRO_ACCOUNTS: PRO_EMAIL, PRO_AERODATABOX_API_KEY: "test-key", PRO_AERODATABOX_MONTHLY_BUDGET: "600" });
    let upstreamCalls = 0;
    const mockFetch = (async () => {
      upstreamCalls += 1;
      return new Response(JSON.stringify([{
        number: "LY 7",
        status: "Delayed",
        departure: { gate: "B12", terminal: "4", scheduledTime: { local: "2027-06-16 18:00-04:00" }, revisedTime: { local: "2027-06-16 19:00-04:00" } },
      }]), { status: 200 });
    }) as typeof fetch;

    const first = await fetchSharedAeroDataBoxFlight("LY 7", "2027-06-16", { fetchImpl: mockFetch, now });
    assert.equal(first.ok, true);
    if (first.ok) {
      assert.equal(first.cached, false);
      assert.equal(first.attribution, AERODATABOX_ATTRIBUTION);
    }
    const second = await fetchProFlightStatus("f1", "LY 7", "2027-06-16", { fetchImpl: mockFetch, now });
    assert.equal(second.ok, true);
    if (second.ok) {
      assert.equal(second.cached, true);
      assert.equal(second.snapshot.departureGate, "B12");
      assert.equal(second.snapshot.delayMinutes, 60);
      assert.equal(second.attribution, "Flight data: AeroDataBox");
    }
    assert.equal(upstreamCalls, 1, "shared cache prevents duplicate AeroDataBox calls");

    // Sparse recheck ladder (~22 units/flight)
    const depMs = Date.parse("2027-06-16T18:00:00Z");
    assert.equal(sparseFlightRecheckMs(depMs, depMs - 30 * 3600_000), null);
    assert.equal(sparseFlightRecheckMs(depMs, depMs - 12 * 3600_000), 6 * 3600_000);
    assert.equal(sparseFlightRecheckMs(depMs, depMs - 4 * 3600_000), 60 * 60_000);
    assert.equal(sparseFlightRecheckMs(depMs, depMs - 60 * 60_000), 30 * 60_000);
    assert.equal(sparseFlightRecheckMs(depMs, depMs), null);

    // Attribution in email & push text
    const sampleAlert = { id: "a1", kind: "gate_change" as const, title: "LY 7 gate B12", note: "Moved from B4", createdAt: now.toISOString(), acknowledged: false };
    assert.match(renderProFlightAlertEmailText("Rome", [sampleAlert]), /Flight data: AeroDataBox/);
    assert.match(renderProFlightAlertPushBody(sampleAlert, "Rome"), /Flight data: AeroDataBox/);
  });

  it("price-drop alerts detect drops and never expose the name Stay22 to users", async () => {
    setWgiConfig({ PRO_ACCOUNTS: PRO_EMAIL });
    const hotelLink = buildPartnerLinkForWatch({ kind: "hotel", destination: "Rome", departDate: "2027-06-01", returnDate: "2027-06-05" });
    assert.equal(hotelLink.partnerLabel, "Opens Booking.com");
    assert.equal(hotelLink.partnerLabel.toLowerCase().includes("stay22"), false);

    const createRes = await proPricePOST(
      authedReq("https://www.whitegloveitineraries.com/api/pro/price-alerts", PRO_EMAIL, {
        method: "POST",
        body: {
          tripId: "trip-1",
          kind: "hotel",
          destination: "Rome",
          departDate: "2027-06-01",
          returnDate: "2027-06-05",
          baselinePrice: 500,
          currentPrice: 420,
          currency: "USD",
        },
      }),
    );
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { watch: { id: string; partnerLabel: string }; alert: { dropAmount: number; dropPercent: number; partnerLabel: string } | null };
    assert.equal(created.watch.partnerLabel, "Opens Booking.com");
    assert.equal(created.alert?.dropAmount, 80);
    assert.equal(created.alert?.dropPercent, 16);
    assert.equal(created.alert?.partnerLabel, "Opens Booking.com");

    const watches = await listPriceWatches(PRO_EMAIL);
    assert.equal(watches.length, 1);
    assert.equal(evaluatePriceDrop(watches[0], 495), null);

    const delRes = await proPriceDELETE(
      authedReq(`https://www.whitegloveitineraries.com/api/pro/price-alerts?id=${created.watch.id}`, PRO_EMAIL, { method: "DELETE" }),
    );
    assert.equal(delRes.status, 200);
    assert.equal((await listPriceWatches(PRO_EMAIL)).length, 0);
    await savePriceWatches(OTHER_EMAIL, watches);
    assert.equal((await listPriceWatches(OTHER_EMAIL)).length, 0);
  });

  it("supports Pro Gemini paid tier, paid geocoder, Duffel test rules, and Stripe test mode when configured", async () => {
    setWgiConfig({
      PRO_ACCOUNTS: PRO_EMAIL,
      PRO_GEMINI_PAID_ENABLED: "1",
      PRO_GEMINI_PAID_API_KEY: "gem-paid-key",
      PRO_GEOCODER_PROVIDER: "geoapify",
      PRO_GEOCODER_API_KEY: "geo-key",
      PRO_DUFFEL_TEST_TOKEN: "duffel_test_abc",
      PRO_STRIPE_TEST_SECRET_KEY: "sk_test_abc",
      PRO_STRIPE_TEST_PUBLISHABLE_KEY: "pk_test_abc",
    });

    const gem = resolveProGemini(PRO_EMAIL);
    assert.equal(gem?.paidTier, true);
    assert.equal(gem?.allowEuUk, true);
    assert.equal(gem?.noTraining, true);
    assert.equal(resolveProGemini(OTHER_EMAIL), null);

    const geoHits = await geocodePlacePro("Rome", PRO_EMAIL, {
      fetchImpl: (async () =>
        new Response(JSON.stringify({ results: [{ formatted: "Rome, Italy", lat: 41.9, lon: 12.5, country_code: "it" }] }), { status: 200 })) as typeof fetch,
    });
    assert.equal(geoHits?.[0]?.provider, "geoapify");
    assert.equal(geoHits?.[0]?.countryCode, "IT");

    const duffelRes = await fetchProDuffelRulesQuote(
      { offerId: "off_test_1" },
      {
        fetchImpl: (async () =>
          new Response(
            JSON.stringify({
              data: {
                id: "off_test_1",
                total_amount: "450.00",
                total_currency: "USD",
                conditions: {
                  change_before_departure: { allowed: true, penalty_amount: "75.00", penalty_currency: "USD" },
                  refund_before_departure: { allowed: false, penalty_amount: null, penalty_currency: null },
                },
              },
            }),
            { status: 200 },
          )) as typeof fetch,
      },
    );
    assert.equal(duffelRes.ok, true);
    if (duffelRes.ok) {
      assert.equal(duffelRes.quote.testMode, true);
      assert.equal(duffelRes.quote.changeBeforeDeparture.allowed, true);
      assert.equal(duffelRes.quote.refundBeforeDeparture.allowed, false);
    }

    const pi = await createProTestPaymentIntent(
      { amountCents: 10000, currency: "USD", ownerEmail: PRO_EMAIL, tripId: "t1", unitKey: "u1", idempotencyKey: "k1" },
      {
        fetchImpl: (async () =>
          new Response(JSON.stringify({ id: "pi_test_1", client_secret: "pi_test_1_secret" }), { status: 200 })) as typeof fetch,
      },
    );
    assert.equal("testMode" in pi && pi.testMode, true);
  });

  it("exposes no Pro upsell, badge, or pricing strings in public non-Pro pages", () => {
    const publicFiles = ["app/page.tsx", "app/layout.tsx", "lib/navigation.ts"];
    for (const file of publicFiles) {
      const src = readFileSync(file, "utf8");
      assert.equal(/upgrade to pro|pro version|pro plan|wgi pro/i.test(src), false, `Unexpected Pro string in ${file}`);
    }
  });
});
