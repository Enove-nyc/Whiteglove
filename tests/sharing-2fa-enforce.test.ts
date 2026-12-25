import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { pbkdf2Sync } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";
import { totpAt } from "../lib/totp";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const available = redisServerAvailable();
const OWNER = "org@example.com";
const DINA = "dina@example.com";
const TRIP_SHARE = "TRIPSHAREbbbb2222";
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
    flights: [{ id: "f1", from: "JFK", to: "FCO", date: "2027-01-10", departTime: "18:00", confirmation: "ABC123" }], lodging: [], activities: [],
  };
  const trips = [{ id: "trip1", name: "Rome", shareId: TRIP_SHARE, route: [], createdAt: now, updatedAt: now, itinerary, collaborators: [{ person: DINA, role: "viewer" }] }];
  for (const e of [OWNER, DINA]) await lb.raw(["SET", "white-glove:account:" + e, JSON.stringify(account(e))]);
  await lb.raw(["SET", "white-glove:account-data:" + OWNER, JSON.stringify({ route: [], favorites: [], trips, activeTripId: "trip1", itinerary, itineraryShareId: TRIP_SHARE, itineraryCollaborators: [{ person: DINA, role: "viewer" }], updatedAt: now })]);
  await lb.raw(["SET", "white-glove:itinerary-share:" + TRIP_SHARE, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
}

function req(url: string, init: { body?: unknown; bearer?: string; method?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": "10.4.0." + Math.floor(Math.random() * 250) };
  const body = init.body === undefined ? undefined : JSON.stringify(init.body);
  if (body !== undefined) headers["content-type"] = "application/json";
  if (init.bearer) headers.authorization = "Bearer " + init.bearer;
  return new NextRequest(new URL(url, "https://whitegloveitineraries.com"), { method: init.method ?? (body === undefined ? "GET" : "POST"), headers, body });
}

async function ownerData() {
  const raw = await lb.raw(["GET", "white-glove:account-data:" + OWNER]) as string;
  return JSON.parse(raw) as { trips: { id: string; collaborators?: { person: string; role: string }[]; travelerShares?: Record<string, string>; itinerary: { travelers: { id: string; participantRole?: string }[] } }[] };
}

describe("sharing roles, hideWallet and 2FA login", { skip: !available && "redis-server is not installed" }, () => {
  let ownerToken = "";
  let guestToken = "";
  let sharing: typeof import("../app/api/trip-group/sharing/route");
  let dinaId = "";
  let ownerId = "";

  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
    process.env.WGI_IDENTITY_SECRET = "test-identity-secret-0123456789abcdef";
    process.env.WHITE_GLOVE_SESSION_SECRET = "test-session-secret-0123456789abcdef";
    process.env.WGI_TRAVELER_CODES = "1";
    await seed();
    const I = await import("../lib/traveler-identity");
    const owner = await I.loginForNative(OWNER, PASSWORD, TRIP_SHARE);
    const guest = await I.loginForNative(DINA, PASSWORD, TRIP_SHARE);
    assert.equal(owner.ok, true, JSON.stringify(owner));
    assert.equal(guest.ok, true, JSON.stringify(guest));
    ownerToken = owner.ok ? owner.value.accessToken : "";
    guestToken = guest.ok ? guest.value.accessToken : "";
    sharing = await import("../app/api/trip-group/sharing/route");
    const roster = await I.ensureRoster(OWNER, "trip1");
    for (const m of roster!.members.values()) {
      if (m.role === "organizer") ownerId = m.id;
      if (m.travelerId === "t1") dinaId = m.id;
    }
  });
  after(async () => { await lb?.stop(); });

  test("sharing: edit and view change the real collaborator and traveler access", async () => {
    const store = await import("../lib/account-store");
    const data0 = await ownerData();
    const dinaShare = data0.trips[0].travelerShares?.t1;
    assert.ok(dinaShare, "Dina has a personal door");
    const before = await store.tripAccessByCode(dinaShare!, DINA);
    assert.equal(before?.access.canEdit ?? false, false);

    const edited = await sharing.POST(req("/api/trip-group/sharing", { bearer: ownerToken, body: { code: TRIP_SHARE, guests: [{ id: dinaId, role: "edit", hideWallet: false }, { id: ownerId, role: "view", hideWallet: true }] } }));
    assert.equal(edited.status, 200);
    const data1 = await ownerData();
    assert.equal(data1.trips[0].itinerary.travelers.find((t) => t.id === "t1")?.participantRole, "co-organizer");
    assert.equal(data1.trips[0].collaborators?.find((c) => c.person === DINA)?.role, "editor");
    const canEdit = await store.tripAccessByCode(dinaShare!, DINA);
    assert.equal(canEdit?.access.canEdit, true);
    const sharedEdit = await store.tripAccessByCode(TRIP_SHARE, DINA);
    assert.equal(sharedEdit?.access.canEdit, true);

    const list = await sharing.GET(req("/api/trip-group/sharing?code=" + TRIP_SHARE, { bearer: ownerToken }));
    const guests = (await list.json() as { guests: { id: string; role: string }[] }).guests;
    assert.equal(guests.find((g) => g.id === dinaId)?.role, "edit");
    assert.equal(guests.some((g) => g.id === ownerId), false);

    const denied = await sharing.POST(req("/api/trip-group/sharing", { bearer: guestToken, body: { code: TRIP_SHARE, guests: [{ id: dinaId, role: "view", hideWallet: false }] } }));
    assert.equal(denied.status, 403);

    const viewed = await sharing.POST(req("/api/trip-group/sharing", { bearer: ownerToken, body: { code: TRIP_SHARE, guests: [{ id: dinaId, role: "view", hideWallet: true }] } }));
    assert.equal(viewed.status, 200);
    const data2 = await ownerData();
    assert.equal(data2.trips[0].itinerary.travelers.find((t) => t.id === "t1")?.participantRole, "viewer");
    assert.equal(data2.trips[0].collaborators?.find((c) => c.person === DINA)?.role, "viewer");
    assert.equal((await store.tripAccessByCode(dinaShare!, DINA))?.access.canEdit ?? false, false);
    assert.equal((await store.tripAccessByCode(TRIP_SHARE, DINA))?.access.canEdit ?? false, false);
  });

  test("hideWallet: hidden guest loses wallet and documents; owner keeps everything", async () => {
    const hide = await import("../lib/trip-sharing");
    assert.equal(await hide.walletHiddenFor(OWNER, "trip1", { participantId: dinaId }), true);
    assert.equal(await hide.walletHiddenFor(OWNER, "trip1", { email: DINA }), true);
    assert.equal(await hide.walletHiddenFor(OWNER, "trip1", { travelerId: "t1" }), true);
    assert.equal(await hide.walletHiddenFor(OWNER, "trip1", { email: OWNER, participantId: ownerId }), false);
    assert.equal(await hide.walletHiddenFor(OWNER, "trip1", { travelerId: "t2" }), false);
    const stripped = hide.hideCompanionWallet({ walletGroups: [{ name: "Flights" }], days: [{ items: [{ note: "Reference ABC123." }, { note: "Gate B" }] }] });
    assert.deepEqual(stripped.walletGroups, []);
    assert.equal(stripped.days?.[0].items?.[0].note, "");
    assert.equal(stripped.days?.[0].items?.[1].note, "Gate B");

    const native = await import("../app/api/native/v1/trips/[shareId]/route");
    const guestTrip = await native.GET(req("/api/native/v1/trips/" + TRIP_SHARE, { bearer: guestToken }), { params: Promise.resolve({ shareId: TRIP_SHARE }) });
    assert.equal(guestTrip.status, 200);
    const guestBody = await guestTrip.json() as { wallet?: unknown; trip: { bookingFacts?: unknown } };
    assert.equal(guestBody.wallet, undefined);
    assert.equal(guestBody.trip.bookingFacts, undefined);
    const ownerTrip = await native.GET(req("/api/native/v1/trips/" + TRIP_SHARE, { bearer: ownerToken }), { params: Promise.resolve({ shareId: TRIP_SHARE }) });
    const ownerBody = await ownerTrip.json() as { trip: { bookingFacts?: unknown[] } };
    assert.ok(ownerBody.trip.bookingFacts?.length);
    assert.equal(await hide.tripHasHiddenWallet(OWNER, "trip1"), true);
    const anon = await native.GET(req("/api/native/v1/trips/" + TRIP_SHARE), { params: Promise.resolve({ shareId: TRIP_SHARE }) });
    assert.equal(anon.status, 200);
    const anonBody = await anon.json() as { trip: { bookingFacts?: unknown } };
    assert.equal(anonBody.trip.bookingFacts, undefined);
  });

  test("2FA: web and native login ask for the code when it is on", async () => {
    const twofa = await import("../app/api/native/v1/auth/2fa/route");
    const web = await import("../app/api/account/login/route");
    const nativeLogin = await import("../app/api/native/v1/identity/login/route");
    const begin = await twofa.POST(req("/api/native/v1/auth/2fa", { bearer: ownerToken, body: { action: "begin" } }));
    const { secret } = await begin.json() as { secret: string };
    const verify = await twofa.POST(req("/api/native/v1/auth/2fa", { bearer: ownerToken, body: { action: "verify", code: totpAt(secret) } }));
    assert.equal(verify.status, 200);

    const webNoCode = await web.POST(req("/api/account/login", { body: { email: OWNER, password: PASSWORD } }));
    assert.equal(webNoCode.status, 401);
    assert.equal((await webNoCode.json() as { twoFactorRequired?: boolean }).twoFactorRequired, true);
    assert.equal(webNoCode.cookies.get("wg_session") ?? null, null);
    const webBad = await web.POST(req("/api/account/login", { body: { email: OWNER, password: PASSWORD, code: "000000" === totpAt(secret) ? "111111" : "000000" } }));
    assert.equal(webBad.status, 401);
    const webOk = await web.POST(req("/api/account/login", { body: { email: OWNER, password: PASSWORD, code: totpAt(secret) } }));
    assert.equal(webOk.status, 200);

    const natNoCode = await nativeLogin.POST(req("/api/native/v1/identity/login", { body: { email: OWNER, password: PASSWORD, shareId: TRIP_SHARE } }));
    assert.equal(natNoCode.status, 401);
    const natBody = await natNoCode.json() as { twoFactorRequired?: boolean; accessToken?: string };
    assert.equal(natBody.twoFactorRequired, true);
    assert.equal(natBody.accessToken, undefined);
    const natWrongPassword = await nativeLogin.POST(req("/api/native/v1/identity/login", { body: { email: OWNER, password: "nope-nope-1", shareId: TRIP_SHARE } }));
    assert.equal((await natWrongPassword.json() as { twoFactorRequired?: boolean }).twoFactorRequired, undefined);
    const natOk = await nativeLogin.POST(req("/api/native/v1/identity/login", { body: { email: OWNER, password: PASSWORD, shareId: TRIP_SHARE, code: totpAt(secret) } }));
    assert.equal(natOk.status, 200);

    // An account without 2FA signs in as before.
    const plain = await web.POST(req("/api/account/login", { body: { email: DINA, password: PASSWORD } }));
    assert.equal(plain.status, 200);
  });
});
