/**
 * Google Wallet accepts a native Bearer token only for a trip that token may use.
 * Real redis-server behind an Upstash-shaped loopback. Skipped without redis-server.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { generateKeyPairSync } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const available = redisServerAvailable();
const OWNER = "wallet-org@example.com";
const TRIP_SHARE = "WALLETTRIPaaaa1111";
const OTHER_SHARE = "WALLETOTHERbbbb2222";

let lb: Loopback;

function itinerary(title: string, flightId: string) {
  return {
    title,
    startDate: "2027-01-10",
    endDate: "2027-01-20",
    travelers: [{ id: "t1", name: "Dina Cohen" }, { id: "p1", name: "Sara Katz" }],
    days: [],
    flights: [{ id: flightId, airline: "LY", flightNo: "LY 8", from: "New York (JFK)", to: "Tel Aviv (TLV)", date: "2027-06-13", departTime: "18:30", confirmation: "ABC123" }],
    lodging: [],
    activities: [],
  };
}

describe("wallet bearer access", { skip: !available && "redis-server is not installed" }, () => {
  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
    process.env.WGI_IDENTITY_SECRET = "test-identity-secret-0123456789abcdef";
    process.env.WHITE_GLOVE_SESSION_SECRET = "test-session-secret-0123456789abcdef";
    process.env.WGI_TRAVELER_CODES = "1";
    const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
    process.env.WGI_CONFIG = JSON.stringify({
      WALLET: {
        issuerId: "3388000000023268156",
        client_email: "wallet-test@example.com",
        private_key: pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
      },
    });
    const now = "2026-12-01T00:00:00.000Z";
    const trips = [
      { id: "trip1", name: "Rome", shareId: TRIP_SHARE, route: [], createdAt: now, updatedAt: now, itinerary: itinerary("Rome", "f1") },
      { id: "trip2", name: "Paris", shareId: OTHER_SHARE, route: [], createdAt: now, updatedAt: now, itinerary: itinerary("Paris", "f2") },
    ];
    await lb.raw(["SET", "white-glove:account-data:" + OWNER, JSON.stringify({ route: [], favorites: [], trips, activeTripId: "trip1", updatedAt: now })]);
    await lb.raw(["SET", "white-glove:itinerary-share:" + TRIP_SHARE, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
    await lb.raw(["SET", "white-glove:itinerary-share:" + OTHER_SHARE, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
  });
  after(async () => { await lb?.stop(); });

  async function tokenFor(tripId: string, travelerId: string, share: string) {
    const L = await import("../lib/traveler-identity");
    const issued = await L.issuePersonalCode(OWNER, tripId, travelerId);
    assert.ok(issued);
    const redeemed = await L.redeemForNative(share, issued!.code);
    assert.equal(redeemed.ok, true);
    if (!redeemed.ok) throw new Error("redeem failed");
    return redeemed.value.accessToken as string;
  }

  test("a member Bearer token gets a save link", async () => {
    const { serveLightWallet } = await import("../lib/light-wallet");
    const token = await tokenFor("trip1", "t1", TRIP_SHARE);
    const res = await serveLightWallet(new Request("https://preview.example/api/wallet/google?share=" + TRIP_SHARE + "&item=f1&type=flight&kind=t", {
      headers: { authorization: "Bearer " + token },
    }));
    assert.equal(res.status, 200);
    const body = await res.json() as { saveUrl?: string; itemId?: string; type?: string };
    assert.equal(body.itemId, "f1");
    assert.equal(body.type, "flight");
    assert.match(body.saveUrl ?? "", /^https:\/\/pay\.google\.com\/gp\/v\/save\//);
  });

  test("a Bearer token for a different trip is refused", async () => {
    const { serveLightWallet } = await import("../lib/light-wallet");
    const token = await tokenFor("trip2", "p1", OTHER_SHARE);
    const res = await serveLightWallet(new Request("https://preview.example/api/wallet/google?share=" + TRIP_SHARE + "&item=f1&type=flight&kind=t", {
      headers: { authorization: "Bearer " + token },
    }));
    assert.ok(res.status === 401 || res.status === 404, "status " + res.status);
    const body = await res.json() as { saveUrl?: string };
    assert.equal(body.saveUrl, undefined);
  });

  test("no token and no cookie gets 401", async () => {
    const { serveLightWallet } = await import("../lib/light-wallet");
    const res = await serveLightWallet(new Request("https://preview.example/api/wallet/google?share=" + TRIP_SHARE + "&item=f1&type=flight&kind=t"));
    assert.equal(res.status, 401);
  });
});
