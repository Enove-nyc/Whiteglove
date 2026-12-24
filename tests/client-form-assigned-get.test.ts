/**
 * App 2.1.19 G19: GET /api/client-form/{shareId} returns the assigned traveler-details form to the
 * Bearer traveler it is assigned to, and keeps the open-form response unchanged for everyone else.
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
const DINA_DOOR = "DINADOORcccc3333dddd";
const PASSWORD = "Correct-horse-9";
let lb: Loopback;

function account(email: string) {
  const salt = "a".repeat(32);
  return { email, identityKind: "email", name: email.split("@")[0], salt, passwordHash: pbkdf2Sync(PASSWORD, salt, 120_000, 64, "sha256").toString("hex"), createdAt: "2026-11-01T00:00:00.000Z", verifiedAt: "2026-11-01T00:00:00.000Z" };
}
async function seed() {
  const now = "2026-12-01T00:00:00.000Z";
  const itinerary = { title: "Rome", startDate: "2027-01-10", endDate: "2027-01-20", days: [], flights: [], lodging: [], activities: [],
    travelers: [{ id: "t1", name: "Dina Cohen", email: DINA, hasOwnAccess: true }, { id: "t2", name: "Moshe Cohen" }, { id: "t3", name: "Avi Levi" }] };
  const trips = [{ id: "trip1", name: "Rome", shareId: TRIP_SHARE, route: [], createdAt: now, updatedAt: now, travelerShares: { t1: DINA_DOOR }, itinerary,
    formTemplate: { fields: [{ id: "f1", kind: "custom", label: "Seat", required: true }, { id: "f2", kind: "standard", key: "passportNumber", required: false }], collection: { mode: "individual", assignments: { t2: "t2" } }, updatedAt: now } }];
  await lb.raw(["SET", "white-glove:account:" + OWNER, JSON.stringify(account(OWNER))]);
  await lb.raw(["SET", "white-glove:account:" + DINA, JSON.stringify(account(DINA))]);
  await lb.raw(["SET", "white-glove:account-data:" + OWNER, JSON.stringify({ route: [], favorites: [], trips, activeTripId: "trip1", updatedAt: now })]);
  await lb.raw(["SET", "white-glove:itinerary-share:" + TRIP_SHARE, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
  await lb.raw(["SET", "white-glove:traveler-share:" + DINA_DOOR, JSON.stringify({ ownerEmail: OWNER, tripId: "trip1", travelerId: "t1", invitedEmail: DINA })]);
  await lb.raw(["SET", "white-glove:traveler-invites:" + DINA, JSON.stringify([DINA_DOOR])]);
}
function req(url: string, init: { body?: unknown; bearer?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": "10.3.0." + Math.floor(Math.random() * 250) };
  const body = init.body === undefined ? undefined : JSON.stringify(init.body);
  if (body !== undefined) headers["content-type"] = "application/json";
  if (init.bearer) headers.authorization = "Bearer " + init.bearer;
  return new NextRequest(new URL(url, "https://whitegloveitineraries.com"), { method: body === undefined ? "GET" : "POST", headers, body });
}
const ok = <T,>(o: { ok: boolean; value?: T; status?: number; error?: string }): T => { assert.equal(o.ok, true, "expected ok, got " + o.status + " " + o.error); return o.value as T; };

describe("assigned traveler form over GET /api/client-form", { skip: !available && "redis-server is not installed" }, () => {
  let moshe: { accessToken: string; door: string };
  let avi: { accessToken: string; door: string };
  let form: typeof import("../app/api/client-form/[shareId]/route");
  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
    process.env.WGI_IDENTITY_SECRET = "test-identity-secret-0123456789abcdef";
    process.env.WHITE_GLOVE_SESSION_SECRET = "test-session-secret-0123456789abcdef";
    process.env.WGI_TRAVELER_CODES = "1";
    await seed();
    const I = await import("../lib/traveler-identity");
    form = await import("../app/api/client-form/[shareId]/route");
    const m = ok(await I.redeemForNative(TRIP_SHARE, (await I.issuePersonalCode(OWNER, "trip1", "t2"))!.code));
    moshe = { accessToken: m.accessToken, door: m.participant.trip.travelerShareId! };
    const a = ok(await I.redeemForNative(TRIP_SHARE, (await I.issuePersonalCode(OWNER, "trip1", "t3"))!.code));
    avi = { accessToken: a.accessToken, door: a.participant.trip.travelerShareId! };
  });
  after(async () => { await lb?.stop(); });

  const get = (shareId: string, bearer?: string) => form.GET(req("/api/client-form/" + shareId, { bearer }), { params: Promise.resolve({ shareId }) });

  test("the assigned Bearer traveler gets {template, tripName, people, drafts?, progress}, with no emails", async () => {
    const first = await get(moshe.door, moshe.accessToken);
    assert.equal(first.status, 200);
    const b = await first.json();
    assert.deepEqual(b.people, [{ id: "t2", name: "Moshe Cohen" }]);
    assert.deepEqual(b.template.fields.map((f: { id: string }) => f.id), ["f1", "f2"]);
    assert.equal(b.tripName, "Rome");
    assert.equal("advisor" in b, false);
    const saved = await form.POST(req("/api/client-form/" + moshe.door, { body: { assignedAnswers: { t2: { f1: "Aisle" } }, complete: true }, bearer: moshe.accessToken }), { params: Promise.resolve({ shareId: moshe.door }) });
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), { ok: true });
    const res = await get(moshe.door, moshe.accessToken);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
    const body = await res.json();
    assert.deepEqual(body.drafts, { t2: { f1: "Aisle" } });
    assert.ok(Array.isArray(body.progress));
    assert.doesNotMatch(JSON.stringify(body), /@|ownerEmail|representative|tripId/);
  });

  test("a traveler the form is not assigned to, and signed-out callers, get no assigned form", async () => {
    const other = await get(avi.door, avi.accessToken);
    assert.equal(other.status, 404);
    assert.equal("people" in (await other.json()), false);
    assert.equal((await get(moshe.door)).status, 404);
    const crossed = await get(avi.door, moshe.accessToken);
    assert.ok([401, 403, 404].includes(crossed.status), String(crossed.status));
  });

  test("a collection form is never served as an open form", async () => {
    assert.equal((await get(TRIP_SHARE)).status, 404);
    assert.equal((await get(DINA_DOOR)).status, 404);
  });
});
