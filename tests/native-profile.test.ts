/**
 * Companion profile sync against a real redis-server. Skipped when redis-server
 * is not installed. Nothing here touches production.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { pbkdf2Sync } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const available = redisServerAvailable();
const OWNER = "org@example.com";
const DINA = "dina@example.com";
const TRIP_SHARE = "TRIPSHAREaaaa1111";
const TRIP2_SHARE = "TRIPTWObbbb2222";
const DINA_DOOR = "DINADOORcccc3333dddd";
const PASSWORD = "Correct-horse-9";

let lb: Loopback;

function account(email: string) {
  const salt = "a".repeat(32);
  return { email, identityKind: "email", name: email.split("@")[0], salt, passwordHash: pbkdf2Sync(PASSWORD, salt, 120_000, 64, "sha256").toString("hex"), createdAt: "2026-11-01T00:00:00.000Z", verifiedAt: "2026-11-01T00:00:00.000Z" };
}
function itinerary(title: string, travelers: unknown[]) {
  return { title, startDate: "2027-01-10", endDate: "2027-01-20", travelers, days: [], flights: [], lodging: [], activities: [] };
}
async function seed() {
  const now = "2026-12-01T00:00:00.000Z";
  const trips = [
    { id: "trip1", name: "Rome", shareId: TRIP_SHARE, route: [], createdAt: now, updatedAt: now,
      travelerShares: { t1: DINA_DOOR },
      itinerary: itinerary("Rome", [
        { id: "t1", name: "Dina Cohen", email: DINA, hasOwnAccess: true },
        { id: "t2", name: "Moshe Cohen" },
      ]),
    },
    { id: "trip2", name: "Paris", shareId: TRIP2_SHARE, route: [], createdAt: now, updatedAt: now, itinerary: itinerary("Paris", [{ id: "p1", name: "Sara Katz" }]) },
  ];
  await lb.raw(["SET", `white-glove:account:${OWNER}`, JSON.stringify(account(OWNER))]);
  await lb.raw(["SET", `white-glove:account:${DINA}`, JSON.stringify(account(DINA))]);
  await lb.raw(["SET", `white-glove:account-data:${OWNER}`, JSON.stringify({ route: [], favorites: [], trips, activeTripId: "trip1", updatedAt: now })]);
  await lb.raw(["SET", `white-glove:account-data:${DINA}`, JSON.stringify({ route: [], favorites: [], updatedAt: now })]);
  await lb.raw(["SET", `white-glove:itinerary-share:${TRIP_SHARE}`, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
  await lb.raw(["SET", `white-glove:itinerary-share:${TRIP2_SHARE}`, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
  await lb.raw(["SET", `white-glove:traveler-share:${DINA_DOOR}`, JSON.stringify({ ownerEmail: OWNER, tripId: "trip1", travelerId: "t1", invitedEmail: DINA })]);
  await lb.raw(["SET", `white-glove:traveler-invites:${DINA}`, JSON.stringify([DINA_DOOR])]);
}

function req(url: string, init: { method?: string; body?: unknown; bearer?: string; cookie?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": "10.0.0.8" };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.bearer) headers.authorization = `Bearer ${init.bearer}`;
  if (init.cookie) headers.cookie = init.cookie;
  return new NextRequest(new URL(url, "https://whitegloveitineraries.com"), { method: init.method ?? (init.body !== undefined ? "POST" : "GET"), headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
}

async function login(email: string, shareId: string) {
  const { POST } = await import("../app/api/native/v1/identity/login/route");
  const res = await POST(req("/api/native/v1/identity/login", { body: { email, password: PASSWORD, shareId } }));
  assert.equal(res.status, 200);
  return (await res.json() as { accessToken: string }).accessToken;
}

describe("native profile sync", { skip: !available && "redis-server is not installed" }, () => {
  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
    process.env.WGI_IDENTITY_SECRET = "test-identity-secret-0123456789abcdef";
    process.env.WHITE_GLOVE_SESSION_SECRET = "test-session-secret-0123456789abcdef";
    process.env.WGI_TRAVELER_CODES = "1";
    await seed();
  });
  after(async () => { await lb?.stop(); });

  test("401 without a token or with an invalid one", async () => {
    const { GET, PUT } = await import("../app/api/native/v1/profile/route");
    const missing = await GET(req("/api/native/v1/profile"));
    assert.equal(missing.status, 401);
    const bad = await GET(req("/api/native/v1/profile", { bearer: "not-a-token" }));
    assert.equal(bad.status, 401);
    const put = await PUT(req("/api/native/v1/profile", { method: "PUT", body: { homeCity: "Rome", homeAirport: "FCO", travelers: [] } }));
    assert.equal(put.status, 401);
    const text = await missing.text();
    assert.equal(text.includes(OWNER), false);
    assert.equal(text.includes("Rome"), false);
  });

  test("PUT then GET round trip, and 400 on a bad airport or enum", async () => {
    const token = await login(OWNER, TRIP_SHARE);
    const { GET, PUT } = await import("../app/api/native/v1/profile/route");
    const saved = await PUT(req("/api/native/v1/profile", {
      method: "PUT",
      bearer: token,
      body: { homeCity: "Jerusalem", homeAirport: "tlv", travelers: [{ id: "t1", seat: "window", meal: "kosher" }, { id: "t2", seat: "aisle", meal: "child" }] },
    }));
    assert.equal(saved.status, 200);
    const body = await saved.json() as { homeCity: string; homeAirport: string; travelers: { id: string; seat: string; meal: string }[] };
    assert.equal(body.homeCity, "Jerusalem");
    assert.equal(body.homeAirport, "TLV");
    assert.equal(body.travelers.find((row) => row.id === "t1")?.seat, "window");
    assert.equal(body.travelers.find((row) => row.id === "t2")?.meal, "child");

    const read = await GET(req("/api/native/v1/profile", { bearer: token }));
    assert.equal(read.status, 200);
    assert.deepEqual(await read.json(), body);

    const airport = await PUT(req("/api/native/v1/profile", { method: "PUT", bearer: token, body: { homeCity: "Jerusalem", homeAirport: "TELAVIV", travelers: [] } }));
    assert.equal(airport.status, 400);
    const seat = await PUT(req("/api/native/v1/profile", { method: "PUT", bearer: token, body: { homeCity: "Jerusalem", homeAirport: "TLV", travelers: [{ id: "t1", seat: "middle", meal: "kosher" }] } }));
    assert.equal(seat.status, 400);
    const meal = await PUT(req("/api/native/v1/profile", { method: "PUT", bearer: token, body: { homeCity: "Jerusalem", homeAirport: "TLV", travelers: [{ id: "t1", seat: "window", meal: "steak" }] } }));
    assert.equal(meal.status, 400);
  });

  test("website save shows in the app, and an app save shows on the website", async () => {
    const token = await login(OWNER, TRIP_SHARE);
    const { createAccountSession, accountCookieName } = await import("../lib/account-session");
    const cookie = `${accountCookieName()}=${createAccountSession(OWNER)}`;
    const website = await import("../app/api/account/traveler-profile/route");
    const put = await website.PUT(req("/api/account/traveler-profile", {
      method: "PUT",
      cookie,
      body: { homeCity: "London", homeAirport: "lhr", seat: "aisle", meal: "vegetarian" },
    }));
    assert.equal(put.status, 200);

    const { GET } = await import("../app/api/native/v1/profile/route");
    const app = await GET(req("/api/native/v1/profile", { bearer: token }));
    assert.equal(app.status, 200);
    const fromApp = await app.json() as { homeCity: string; homeAirport: string; travelers: { id: string; seat: string; meal: string }[] };
    assert.equal(fromApp.homeCity, "London");
    assert.equal(fromApp.homeAirport, "LHR");
    assert.equal(fromApp.travelers.find((row) => row.id === "t1")?.seat, "aisle");
    assert.equal(fromApp.travelers.find((row) => row.id === "t1")?.meal, "vegetarian");

    const { PUT } = await import("../app/api/native/v1/profile/route");
    const nativeSave = await PUT(req("/api/native/v1/profile", {
      method: "PUT",
      bearer: token,
      body: { homeCity: "Madrid", homeAirport: "mad", travelers: [{ id: "t1", seat: "window", meal: "vegan" }] },
    }));
    assert.equal(nativeSave.status, 200);
    const site = await website.GET(req("/api/account/traveler-profile", { cookie }));
    assert.equal(site.status, 200);
    const profile = (await site.json() as { profile: { homeCity: string; homeAirport: string; seat: string; meal: string } }).profile;
    assert.equal(profile.homeCity, "Madrid");
    assert.equal(profile.homeAirport, "MAD");
    assert.equal(profile.seat, "window");
    assert.equal(profile.meal, "vegan");
  });

  test("one account cannot read or write another account's profile", async () => {
    const ownerToken = await login(OWNER, TRIP_SHARE);
    const dinaToken = await login(DINA, DINA_DOOR);
    const { GET, PUT } = await import("../app/api/native/v1/profile/route");
    const ownerSave = await PUT(req("/api/native/v1/profile", {
      method: "PUT",
      bearer: ownerToken,
      body: { homeCity: "Owner City", homeAirport: "JFK", travelers: [{ id: "t2", seat: "aisle", meal: "halal" }] },
    }));
    assert.equal(ownerSave.status, 200);

    const dinaRead = await GET(req("/api/native/v1/profile", { bearer: dinaToken }));
    assert.equal(dinaRead.status, 200);
    const dinaBody = await dinaRead.text();
    assert.equal(dinaBody.includes("Owner City"), false);
    assert.equal(dinaBody.includes("JFK"), false);
    assert.equal(dinaBody.includes(OWNER), false);

    const foreign = await PUT(req("/api/native/v1/profile", {
      method: "PUT",
      bearer: dinaToken,
      body: { homeCity: "Dina City", homeAirport: "EWR", travelers: [{ id: "t2", seat: "window", meal: "kosher" }] },
    }));
    assert.equal(foreign.status, 400);

    const ownerRead = await GET(req("/api/native/v1/profile", { bearer: ownerToken }));
    const ownerBody = await ownerRead.json() as { homeCity: string };
    assert.equal(ownerBody.homeCity, "Owner City");
  });
});
