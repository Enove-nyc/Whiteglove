/**
 * App 2.1.19 server parity: /api/trip-group/suggestions (GET, POST), /api/trip-group/days (removeEmpty, restore)
 * and explicit end times on activity items in the native trip. Real redis-server behind the Upstash-shaped loopback.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { pbkdf2Sync } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";
import { dayIsEmpty } from "../app/api/trip-group/days/route";
import { readSuggestionDraft, isIsoDate } from "@/lib/trip-parity-store";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const available = redisServerAvailable();
const OWNER = "org@example.com";
const DINA = "dina@example.com";
const STRANGER = "stranger@example.com";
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
  const itinerary = {
    title: "Rome", startDate: "2027-01-10", endDate: "2027-01-14", days: [],
    travelers: [{ id: "t1", name: "Dina Cohen", email: DINA, hasOwnAccess: true }, { id: "t2", name: "Moshe Cohen" }],
    flights: [{ id: "f1", from: "JFK", to: "FCO", date: "2027-01-10", departTime: "17:30", arriveTime: "07:45", arriveDate: "2027-01-11" }],
    lodging: [{ id: "l1", name: "Hotel Roma", checkIn: "2027-01-11", checkOut: "2027-01-14", coordinates: "41.9028, 12.4964" }],
    activities: [
      { id: "a1", name: "Colosseum tour", date: "2027-01-11", startTime: "09:00", durationMins: 120, coordinates: "41.8902, 12.4922" },
      { id: "a2", name: "Dinner in Trastevere", date: "2027-01-12", startTime: "20:00", endTime: "22:00", coordinates: "41.8893, 12.4697" },
      { id: "a3", name: "Late walk", date: "2027-01-12", startTime: "23:30", endTime: "00:30", coordinates: "41.8893, 12.4697" },
    ],
  };
  const trips = [{ id: "trip1", name: "Rome", shareId: TRIP_SHARE, route: [], createdAt: now, updatedAt: now, travelerShares: { t1: DINA_DOOR }, itinerary }];
  for (const e of [OWNER, DINA, STRANGER]) await lb.raw(["SET", `white-glove:account:${e}`, JSON.stringify(account(e))]);
  await lb.raw(["SET", `white-glove:account-data:${OWNER}`, JSON.stringify({ route: [], favorites: [], trips, activeTripId: "trip1", updatedAt: now })]);
  await lb.raw(["SET", `white-glove:itinerary-share:${TRIP_SHARE}`, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
  await lb.raw(["SET", `white-glove:traveler-share:${DINA_DOOR}`, JSON.stringify({ ownerEmail: OWNER, tripId: "trip1", travelerId: "t1", invitedEmail: DINA })]);
  await lb.raw(["SET", `white-glove:traveler-invites:${DINA}`, JSON.stringify([DINA_DOOR])]);
}
function req(url: string, init: { body?: unknown; bearer?: string; method?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.2.0.${Math.floor(Math.random() * 250)}` };
  const body = init.body === undefined ? undefined : JSON.stringify(init.body);
  if (body !== undefined) headers["content-type"] = "application/json";
  if (init.bearer) headers.authorization = `Bearer ${init.bearer}`;
  return new NextRequest(new URL(url, "https://whitegloveitineraries.com"), { method: init.method ?? (body === undefined ? "GET" : "POST"), headers, body });
}
const ok = <T,>(o: { ok: boolean; value?: T; status?: number; error?: string }): T => { assert.equal(o.ok, true, `expected ok, got ${o.status} ${o.error}`); return o.value as T; };

test("suggestion drafts: title required and capped, dates and times checked, blanks dropped", () => {
  assert.deepEqual(readSuggestionDraft({ title: "  Pasta   class ", dayDate: "2027-01-12", time: "19:00", place: "Trastevere", note: "" }), { title: "Pasta class", dayDate: "2027-01-12", time: "19:00", place: "Trastevere" });
  assert.equal(readSuggestionDraft({ title: "" }), null);
  assert.equal(readSuggestionDraft({ title: "x".repeat(121) }), null);
  assert.equal(readSuggestionDraft({ title: "a", dayDate: "2027-02-30" }), null);
  assert.equal(readSuggestionDraft({ title: "a", time: "25:00" }), null);
  assert.equal(isIsoDate("2027-01-12"), true);
  assert.equal(isIsoDate("Jan 12"), false);
});

test("a day is empty only with no flight, activity, check-in or check-out on it", () => {
  const itin = { flights: [{ id: "f", from: "JFK", to: "FCO", date: "2027-01-10" }], lodging: [{ id: "l", name: "H", checkIn: "2027-01-11", checkOut: "2027-01-14" }], activities: [{ id: "a", name: "A", date: "2027-01-12" }] };
  assert.equal(dayIsEmpty(itin as never, "2027-01-13"), true);
  for (const d of ["2027-01-10", "2027-01-11", "2027-01-12", "2027-01-14"]) assert.equal(dayIsEmpty(itin as never, d), false, d);
});

describe("app 2.1.19 server routes", { skip: !available && "redis-server is not installed" }, () => {
  type L = typeof import("../lib/traveler-identity");
  let I: L;
  let moshe: { accessToken: string; participant: { id: string } };
  let dina: { accessToken: string; participant: { id: string } };
  let suggestions: typeof import("../app/api/trip-group/suggestions/route");
  let days: typeof import("../app/api/trip-group/days/route");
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
    suggestions = await import("../app/api/trip-group/suggestions/route");
    days = await import("../app/api/trip-group/days/route");
    trips = await import("../app/api/native/v1/trips/[shareId]/route");
    const m = await I.issuePersonalCode(OWNER, "trip1", "t2");
    moshe = ok(await I.redeemForNative(TRIP_SHARE, m!.code));
    dina = ok(await I.loginForNative(DINA, PASSWORD, null));
  });
  after(async () => { await lb?.stop(); });

  test("suggestions: POST 201 { id, createdAt }; GET lists newest first for every member; no emails", async () => {
    const post = await suggestions.POST(req("/api/trip-group/suggestions", { body: { code: TRIP_SHARE, title: "Pasta class", dayDate: "2027-01-12", time: "19:00", place: "Trastevere", note: "Near the hotel" }, bearer: moshe.accessToken }));
    assert.equal(post.status, 201);
    const created = await post.json();
    assert.deepEqual(Object.keys(created).sort(), ["createdAt", "id"]);
    assert.ok(!Number.isNaN(Date.parse(created.createdAt)));
    const post2 = await suggestions.POST(req("/api/trip-group/suggestions", { body: { code: TRIP_SHARE, title: "Gelato" }, bearer: dina.accessToken }));
    assert.equal(post2.status, 201);
    const list = await suggestions.GET(req(`/api/trip-group/suggestions?code=${TRIP_SHARE}`, { bearer: dina.accessToken }));
    assert.equal(list.status, 200);
    assert.equal(list.headers.get("cache-control"), "private, no-store");
    const body = await list.json();
    assert.deepEqual(body.suggestions.map((s: { title: string }) => s.title), ["Gelato", "Pasta class"]);
    assert.equal(body.suggestions[1].id, created.id);
    assert.equal(body.suggestions[1].memberId, moshe.participant.id);
    assert.equal(body.suggestions[1].place, "Trastevere");
    assert.doesNotMatch(JSON.stringify(body), /@/);
  });

  test("suggestions: signed out, bad input, bad code", async () => {
    const anonPost = await suggestions.POST(req("/api/trip-group/suggestions", { body: { code: TRIP_SHARE, title: "Nope" } }));
    assert.ok([401, 403, 404].includes(anonPost.status), String(anonPost.status));
    const anonGet = await suggestions.GET(req(`/api/trip-group/suggestions?code=${TRIP_SHARE}`));
    assert.ok([401, 403, 404].includes(anonGet.status), String(anonGet.status));
    const bad = await suggestions.POST(req("/api/trip-group/suggestions", { body: { code: TRIP_SHARE, title: "" }, bearer: moshe.accessToken }));
    assert.equal(bad.status, 400);
    const badTime = await suggestions.POST(req("/api/trip-group/suggestions", { body: { code: TRIP_SHARE, title: "x", time: "7pm" }, bearer: moshe.accessToken }));
    assert.equal(badTime.status, 400);
    const short = await suggestions.GET(req("/api/trip-group/suggestions?code=short", { bearer: moshe.accessToken }));
    assert.equal(short.status, 404);
  });


  test("suggestions: DELETE removes the author's own suggestion; another member cannot; the owner can", async () => {
    const mine = await (await suggestions.POST(req("/api/trip-group/suggestions", { body: { code: TRIP_SHARE, title: "Author delete" }, bearer: moshe.accessToken }))).json();
    const theirs = await (await suggestions.POST(req("/api/trip-group/suggestions", { body: { code: TRIP_SHARE, title: "Owner delete" }, bearer: moshe.accessToken }))).json();
    const denied = await suggestions.DELETE(req("/api/trip-group/suggestions", { method: "DELETE", body: { code: TRIP_SHARE, id: mine.id }, bearer: dina.accessToken }));
    assert.equal(denied.status, 403);
    const gone = await suggestions.DELETE(req("/api/trip-group/suggestions", { method: "DELETE", body: { code: TRIP_SHARE, id: mine.id }, bearer: moshe.accessToken }));
    assert.equal(gone.status, 200);
    assert.deepEqual(await gone.json(), { ok: true, id: mine.id });
    const { createSessionCookie, accountCookieName } = await import("../lib/account-core");
    const ownerReq = req("/api/trip-group/suggestions", { method: "DELETE", body: { code: TRIP_SHARE, id: theirs.id } });
    ownerReq.cookies.set(accountCookieName(), createSessionCookie(OWNER));
    const ownerDel = await suggestions.DELETE(ownerReq);
    assert.equal(ownerDel.status, 200, await ownerDel.clone().text());
    const list = await (await suggestions.GET(req(`/api/trip-group/suggestions?code=${TRIP_SHARE}`, { bearer: moshe.accessToken }))).json();
    assert.equal(list.suggestions.some((s: { id: string }) => s.id === mine.id || s.id === theirs.id), false);
    const missing = await suggestions.DELETE(req("/api/trip-group/suggestions", { method: "DELETE", body: { code: TRIP_SHARE, id: mine.id }, bearer: moshe.accessToken }));
    assert.equal(missing.status, 404);
    const anon = await suggestions.DELETE(req("/api/trip-group/suggestions", { method: "DELETE", body: { code: TRIP_SHARE, id: theirs.id } }));
    assert.ok([401, 403, 404].includes(anon.status), String(anon.status));
  });

  test("days: removeEmpty hides an empty day for that traveler only; restore undoes it", async () => {
    const call = (bearer: string, body: Record<string, unknown>) => days.POST(req("/api/trip-group/days", { body: { code: TRIP_SHARE, ...body }, bearer }));
    const removed = await call(moshe.accessToken, { action: "removeEmpty", day: "2027-01-13" });
    assert.equal(removed.status, 200);
    assert.deepEqual(await removed.json(), { ok: true, hiddenDays: ["2027-01-13"] });
    assert.deepEqual(await (await call(dina.accessToken, { action: "get" })).json(), { ok: true, hiddenDays: [] });
    const restored = await call(moshe.accessToken, { action: "restore", day: "2027-01-13" });
    assert.equal(restored.status, 200);
    assert.deepEqual(await restored.json(), { ok: true, hiddenDays: [] });
  });

  test("days: refuses a day with plans, a day outside the trip, bad actions, signed out", async () => {
    const call = (body: Record<string, unknown>, bearer?: string) => days.POST(req("/api/trip-group/days", { body: { code: TRIP_SHARE, ...body }, bearer }));
    const busy = await call({ action: "removeEmpty", day: "2027-01-12" }, moshe.accessToken);
    assert.equal(busy.status, 409); assert.equal((await busy.json()).code, "day_not_empty");
    const outside = await call({ action: "removeEmpty", day: "2027-02-01" }, moshe.accessToken);
    assert.equal(outside.status, 404);
    assert.equal((await call({ action: "wipe", day: "2027-01-13" }, moshe.accessToken)).status, 400);
    assert.equal((await call({ action: "removeEmpty", day: "Wed 13 Jan" }, moshe.accessToken)).status, 400);
    const anon = await call({ action: "removeEmpty", day: "2027-01-13" });
    assert.ok([401, 403, 404].includes(anon.status), String(anon.status));
  });

  test("native trip: explicit activity end times become endLocal; duration still works; flights unchanged", async () => {
    const res = await trips.GET(req(`/api/native/v1/trips/${TRIP_SHARE}`, { bearer: dina.accessToken }), { params: Promise.resolve({ shareId: TRIP_SHARE }) });
    assert.equal(res.status, 200);
    const body = await res.json();
    const items: Array<Record<string, string>> = body.trip.items;
    const by = (id: string) => items.find((i) => i.id === id)!;
    assert.equal(by("a1").endLocal, "2027-01-11T11:00:00+01:00");
    assert.equal(by("a2").endTime, "22:00");
    assert.equal(by("a2").endLocal, "2027-01-12T22:00:00+01:00");
    assert.equal(by("a3").endLocal, "2027-01-13T00:30:00+01:00");
    assert.equal(by("f1").endLocal, "2027-01-11T07:45:00+01:00");
    assert.equal("endLocal" in by("l1"), false);
  });
});
