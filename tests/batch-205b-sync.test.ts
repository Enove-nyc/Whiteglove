/**
 * App 2.0.5 sync (batch 205b): the per-traveler packing checklist API, its last-write-wins merge,
 * and the traveler's own wallet key in the native trip response. Real redis-server behind the
 * Upstash-shaped loopback (skipped when redis-server is missing).
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { createHash, pbkdf2Sync } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";
import { mergePacking, readChanges, PACKING_ITEM_IDS } from "@/lib/packing-checklist-store";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const available = redisServerAvailable();
const OWNER = "org@example.com";
const DINA = "dina@example.com";
const NOW = 1_800_000_000_000;

test("checklist changes: only the 21 built-in ids, booleans and real times; at most 60; future times clamped", () => {
  assert.equal(PACKING_ITEM_IDS.size, 21);
  assert.deepEqual(readChanges([{ id: "b-passport", checked: true, at: NOW }], NOW), [{ id: "b-passport", checked: true, at: NOW }]);
  assert.equal(readChanges([{ id: "b-passport", checked: true, at: NOW + 3_600_000 }], NOW)?.[0].at, NOW + 300_000);
  assert.equal(readChanges([{ id: "x-custom", checked: true, at: NOW }], NOW), null);
  assert.equal(readChanges([{ id: "b-passport", checked: "yes", at: NOW }], NOW), null);
  assert.equal(readChanges([{ id: "b-passport", checked: true }], NOW), null);
  assert.equal(readChanges([], NOW), null);
  assert.equal(readChanges(Array.from({ length: 61 }, () => ({ id: "b-visa", checked: true, at: NOW })), NOW), null);
});

test("last write wins per item, by time", () => {
  const start = { "b-passport": { checked: true, at: 10 }, "b-visa": { checked: false, at: 50 } };
  const { state, written } = mergePacking(start, [{ id: "b-passport", checked: false, at: 20 }, { id: "b-visa", checked: true, at: 40 }, { id: "b-cash", checked: true, at: 5 }]);
  assert.deepEqual(state, { "b-passport": { checked: false, at: 20 }, "b-visa": { checked: false, at: 50 }, "b-cash": { checked: true, at: 5 } });
  assert.deepEqual(written.map((c) => c.id), ["b-passport", "b-cash"]);
});

test("the website checklist syncs through the API, migrates old ticks once and queues offline changes", () => {
  const src = readFileSync(path.join(__dirname, "..", "components", "companion", "PersonalPackingChecklist.tsx"), "utf8");
  assert.match(src, /\/api\/trip-group\/packing/);
  assert.match(src, /wg-personal-packing:/);
  assert.match(src, /removeItem\(legacyKey\)/);
  assert.match(src, /addEventListener\("online"/);
  const copy = readFileSync(path.join(__dirname, "..", "lib", "trip-wallet-copy.ts"), "utf8");
  for (const k of ["packingSynced", "packingSyncing", "packingPending", "packingShared"]) assert.equal(copy.split(k + ":").length - 1, 4, k); // the type + en/es/he
});

test("the camera menu closes on Escape, an outside tap, and when recording starts", () => {
  const src = readFileSync(path.join(__dirname, "..", "components", "companion", "TripChatMedia.tsx"), "utf8");
  assert.match(src, /e\.key === "Escape"/);
  assert.match(src, /addEventListener\("pointerdown"/);
  assert.match(src, /async function startRecording\(\) \{\n    if \(sending \|\| recording\) return;\n    setMenu\(false\);/);
});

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
    { id: "trip1", name: "Rome", shareId: TRIP_SHARE, route: [], createdAt: now, updatedAt: now, travelerShares: { t1: DINA_DOOR },
      itinerary: itinerary("Rome", [{ id: "t1", name: "Dina Cohen", email: DINA, hasOwnAccess: true }, { id: "t2", name: "Moshe Cohen" }]) },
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
function req(url: string, init: { body?: unknown; bearer?: string; raw?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.1.0.${Math.floor(Math.random() * 250)}` };
  const body = init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body));
  if (body !== undefined) headers["content-type"] = "application/json";
  if (init.bearer) headers.authorization = `Bearer ${init.bearer}`;
  return new NextRequest(new URL(url, "https://whitegloveitineraries.com"), { method: body === undefined ? "GET" : "POST", headers, body });
}
const ok = <T,>(o: { ok: boolean; value?: T; status?: number; error?: string }): T => { assert.equal(o.ok, true, `expected ok, got ${o.status} ${o.error}`); return o.value as T; };

describe("packing checklist API and wallet key", { skip: !available && "redis-server is not installed" }, () => {
  type L = typeof import("../lib/traveler-identity");
  let I: L;
  let moshe: { accessToken: string; participant: { id: string } };
  let dina: { accessToken: string; participant: { id: string } };
  let packing: typeof import("../app/api/trip-group/packing/route");
  let trips: typeof import("../app/api/native/v1/trips/[shareId]/route");

  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
    process.env.WGI_IDENTITY_SECRET = "test-identity-secret-0123456789abcdef";
    process.env.WHITE_GLOVE_SESSION_SECRET = "test-session-secret-0123456789abcdef";
    process.env.WGI_TRAVELER_CODES = "1";
    await seed();
    I = await import("../lib/traveler-identity");
    packing = await import("../app/api/trip-group/packing/route");
    trips = await import("../app/api/native/v1/trips/[shareId]/route");
    const m = await I.issuePersonalCode(OWNER, "trip1", "t2");
    moshe = ok(await I.redeemForNative(TRIP_SHARE, m!.code));
    dina = ok(await I.loginForNative(DINA, PASSWORD, null));
  });
  after(async () => { await lb?.stop(); });

  test("get starts empty; set merges; each traveler has their own list; older writes lose", async () => {
    const get = async (bearer: string) => (await packing.POST(req("/api/trip-group/packing", { body: { code: TRIP_SHARE, action: "get" }, bearer }))).json();
    const empty = await get(moshe.accessToken);
    assert.deepEqual(empty, { items: {}, checked: [], total: 21, customItems: [], member: { id: moshe.participant.id } });
    const at = Date.now();
    const set = await packing.POST(req("/api/trip-group/packing", { body: { code: TRIP_SHARE, action: "set", changes: [{ id: "b-passport", checked: true, at }, { id: "b-cash", checked: true, at }] }, bearer: moshe.accessToken }));
    assert.equal(set.status, 200);
    assert.equal(set.headers.get("cache-control"), "private, no-store");
    assert.deepEqual((await set.json()).checked.sort(), ["b-cash", "b-passport"]);
    const stale = await packing.POST(req("/api/trip-group/packing", { body: { code: TRIP_SHARE, action: "set", changes: [{ id: "b-passport", checked: false, at: at - 1000 }, { id: "b-cash", checked: false, at: at + 1 }] }, bearer: moshe.accessToken }));
    assert.deepEqual((await stale.json()).checked, ["b-passport"]);
    assert.deepEqual((await get(dina.accessToken)).checked, []);
  });

  test("errors carry machine codes", async () => {
    const bad = await packing.POST(req("/api/trip-group/packing", { body: { code: TRIP_SHARE, action: "set", changes: [{ id: "nope", checked: true, at: Date.now() }] }, bearer: moshe.accessToken }));
    assert.equal(bad.status, 400); assert.equal((await bad.json()).code, "bad_request");
    const action = await packing.POST(req("/api/trip-group/packing", { body: { code: TRIP_SHARE, action: "wipe" }, bearer: moshe.accessToken }));
    assert.equal(action.status, 400);
    const code = await packing.POST(req("/api/trip-group/packing", { body: { code: "short", action: "get" }, bearer: moshe.accessToken }));
    assert.equal(code.status, 404);
    const anon = await packing.POST(req("/api/trip-group/packing", { body: { code: TRIP_SHARE, action: "get" } }));
    assert.ok(anon.status === 401 || anon.status === 403 || anon.status === 404, String(anon.status));
  });

  test("the native trip carries the bearer traveler's own wallet key, and only theirs", async () => {
    const open = (bearer?: string) => trips.GET(req(`/api/native/v1/trips/${TRIP_SHARE}`, { bearer }), { params: Promise.resolve({ shareId: TRIP_SHARE }) });
    const d = await open(dina.accessToken);
    assert.equal(d.status, 200);
    const body = await d.json();
    assert.equal(body.wallet.key, `traveler:${DINA_DOOR}`);
    assert.equal(body.wallet.scope, createHash("sha256").update(`traveler:${DINA_DOOR}`).digest("hex"));
    const m = await (await open(moshe.accessToken)).json();
    assert.match(m.wallet.key, /^traveler:/); // his personal code made him a door of his own
    assert.notEqual(m.wallet.key, body.wallet.key);
    const anon = await (await open()).json();
    assert.equal(anon.wallet, undefined);
  });
  test("personal packing items: add, rename, toggle, delete, last write wins, owner isolation, 400/404", async () => {
    const call = (bearer: string, body: Record<string, unknown>) =>
      packing.POST(req("/api/trip-group/packing", { body: { code: TRIP_SHARE, ...body }, bearer }));

    // Add custom item
    const addedRes = await call(moshe.accessToken, { action: "add-custom", label: "  Power bank  " });
    assert.equal(addedRes.status, 200);
    const added = await addedRes.json();
    assert.equal(added.customItems.length, 1);
    const item = added.item;
    assert.match(item.id, /^u[a-z0-9]{1,24}$/);
    assert.equal(item.label, "Power bank");
    assert.equal(item.checked, false);

    // Owner isolation: Dina does not see Moshe's custom item and gets 404 trying to rename/delete it
    const dinaGet = await (await call(dina.accessToken, { action: "get" })).json();
    assert.deepEqual(dinaGet.customItems, []);
    assert.equal((await call(dina.accessToken, { action: "rename-custom", id: item.id, label: "Stolen" })).status, 404);
    assert.equal((await call(dina.accessToken, { action: "delete-custom", id: item.id })).status, 404);

    // Toggle & rename with last-write-wins
    const t1 = item.updatedAt + 50;
    const tog = await call(moshe.accessToken, { action: "toggle-custom", id: item.id, checked: true, updatedAt: t1 });
    assert.equal(tog.status, 200);
    assert.equal((await tog.json()).item.checked, true);

    // Stale toggle loses
    const staleTog = await call(moshe.accessToken, { action: "toggle-custom", id: item.id, checked: false, updatedAt: t1 - 20 });
    assert.equal(staleTog.status, 200);
    assert.equal((await staleTog.json()).item.checked, true);

    // Rename succeeds
    const t2 = t1 + 50;
    const ren = await call(moshe.accessToken, { action: "rename-custom", id: item.id, label: "USB-C charger", updatedAt: t2 });
    assert.equal(ren.status, 200);
    assert.equal((await ren.json()).item.label, "USB-C charger");

    // Bad input 400 & unknown item 404
    assert.equal((await call(moshe.accessToken, { action: "add-custom", label: "   " })).status, 400);
    assert.equal((await call(moshe.accessToken, { action: "add-custom", label: "x".repeat(61) })).status, 400);
    assert.equal((await call(moshe.accessToken, { action: "toggle-custom", id: "u999999", checked: true })).status, 404);

    // Delete succeeds and disappears
    const del = await call(moshe.accessToken, { action: "delete-custom", id: item.id, updatedAt: t2 + 50 });
    assert.equal(del.status, 200);
    assert.deepEqual((await del.json()).customItems, []);
    assert.equal((await call(moshe.accessToken, { action: "delete-custom", id: item.id })).status, 404);
  });
});
