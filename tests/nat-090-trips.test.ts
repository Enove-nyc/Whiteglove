import assert from "node:assert/strict";
import { pbkdf2Sync } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";

const available = redisServerAvailable();
const OWNER = "org-nat090@example.com";
const DINA = "dina-nat090@example.com";
const STRANGER = "stranger-nat090@example.com";
const TRIP_SHARE = "NAT090TRIPaaaa1111";
const TRIP2_SHARE = "NAT090TRIPbbbb2222";
const DINA_DOOR = "NAT090DOORcccc3333";
const PASSWORD = "Correct-horse-9";

let lb: Loopback;
let L: typeof import("../lib/traveler-identity");

function account(email: string) {
  const salt = "a".repeat(32);
  return { email, identityKind: "email", name: email.split("@")[0], salt, passwordHash: pbkdf2Sync(PASSWORD, salt, 120_000, 64, "sha256").toString("hex"), createdAt: "2026-11-01T00:00:00.000Z", verifiedAt: "2026-11-01T00:00:00.000Z" };
}

describe("NAT-090 native trips", { skip: !available && "redis-server is not installed" }, () => {
  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
    process.env.WGI_IDENTITY_SECRET = "test-identity-secret-0123456789abcdef";
    process.env.WHITE_GLOVE_SESSION_SECRET = "test-session-secret-0123456789abcdef";
    process.env.WGI_TRAVELER_CODES = "1";
    const now = "2026-12-01T00:00:00.000Z";
    const trips = [
      { id: "trip1", name: "Rome", shareId: TRIP_SHARE, route: [], createdAt: now, updatedAt: now, travelerShares: { t1: DINA_DOOR }, itinerary: { title: "Rome", startDate: "2027-01-10", endDate: "2027-01-20", travelers: [{ id: "t1", name: "Dina", email: DINA }], days: [], flights: [], lodging: [], activities: [] } },
      { id: "trip2", name: "Paris", shareId: TRIP2_SHARE, route: [], createdAt: now, updatedAt: now, itinerary: { title: "Paris", startDate: "2027-02-10", endDate: "2027-02-12", travelers: [], days: [], flights: [], lodging: [], activities: [] } },
    ];
    await lb.raw(["SET", "white-glove:account:" + OWNER, JSON.stringify(account(OWNER))]);
    await lb.raw(["SET", "white-glove:account:" + DINA, JSON.stringify(account(DINA))]);
    await lb.raw(["SET", "white-glove:account:" + STRANGER, JSON.stringify(account(STRANGER))]);
    await lb.raw(["SET", "white-glove:account-data:" + OWNER, JSON.stringify({ route: [], favorites: [], trips, activeTripId: "trip1", updatedAt: now })]);
    await lb.raw(["SET", "white-glove:account-data:" + DINA, JSON.stringify({ route: [], favorites: [], updatedAt: now })]);
    await lb.raw(["SET", "white-glove:account-data:" + STRANGER, JSON.stringify({ route: [], favorites: [], updatedAt: now })]);
    await lb.raw(["SET", "white-glove:itinerary-share:" + TRIP_SHARE, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
    await lb.raw(["SET", "white-glove:itinerary-share:" + TRIP2_SHARE, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
    await lb.raw(["SET", "white-glove:traveler-share:" + DINA_DOOR, JSON.stringify({ ownerEmail: OWNER, tripId: "trip1", travelerId: "t1", invitedEmail: DINA, personal: true })]);
    await lb.raw(["SET", "white-glove:traveler-invites:" + DINA, JSON.stringify([DINA_DOOR])]);
    L = await import("../lib/traveler-identity");
  });
  after(async () => { await lb?.stop(); });

  test("organizer login lists owned trips and switch-trip opens one", async () => {
    const login = await L.loginForNative(OWNER, PASSWORD, null);
    assert.equal(login.ok, true);
    if (!login.ok) return;
    assert.ok(Array.isArray(login.value.trips));
    assert.deepEqual(login.value.trips!.map((t) => t.shareId).sort(), [TRIP_SHARE, TRIP2_SHARE].sort());
    const switched = await L.switchTripForNative(login.value.accessToken, TRIP2_SHARE);
    assert.equal(switched.ok, true);
    if (!switched.ok) return;
    assert.equal(switched.value.participant.role, "organizer");
  });

  test("invited traveler login lists the invited trip and switch-trip accepts the trip share", async () => {
    const login = await L.loginForNative(DINA, PASSWORD, null);
    assert.equal(login.ok, true);
    if (!login.ok) return;
    assert.ok(Array.isArray(login.value.trips));
    assert.equal(login.value.trips!.length, 1);
    assert.equal(login.value.trips![0].shareId, DINA_DOOR);
    const byDoor = await L.switchTripForNative(login.value.accessToken, DINA_DOOR);
    assert.equal(byDoor.ok, true);
    const byTrip = await L.switchTripForNative(login.value.accessToken, TRIP_SHARE);
    assert.equal(byTrip.ok, true);
    if (!byTrip.ok) return;
    assert.equal(byTrip.value.participant.role, "traveler");
    const googleSame = await L.loginForNativeAccount(DINA, null);
    assert.equal(googleSame.ok, true);
    if (!googleSame.ok) return;
    assert.ok(Array.isArray(googleSame.value.trips));
    assert.equal(googleSame.value.trips![0].shareId, DINA_DOOR);
  });

  test("switch-trip is 403 for a trip the account is not part of", async () => {
    const login = await L.loginForNative(DINA, PASSWORD, null);
    assert.equal(login.ok, true);
    if (!login.ok) return;
    const denied = await L.switchTripForNative(login.value.accessToken, TRIP2_SHARE);
    assert.equal(denied.ok, false);
    if (denied.ok) return;
    assert.equal(denied.status, 403);
    const stranger = await L.loginForNative(STRANGER, PASSWORD, null);
    assert.equal(stranger.ok, false);
  });
});
