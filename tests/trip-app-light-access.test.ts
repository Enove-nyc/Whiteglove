import assert from "node:assert/strict";
import test from "node:test";
import { accountCookieName, accountKey, createSessionCookie, dataKey, shareKey, travelerShareKey } from "@/lib/account-core";
import { decideTripApp } from "@/lib/trip-app-light";

const ORIGIN = "https://www.whitegloveitineraries.com";
const OWNER = "owner@example.com";
const TRAV_A = "alice@example.com";
const STRANGER = "stranger@example.com";
const DOOR_A = "doorA123456";
const SHARE_I1 = "shareI12345";

function makeRedisMock() {
  const store = new Map<string, string>();
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (!url.startsWith("https://mock-upstash.test")) return origFetch(input, init);
    const parsed = new URL(url);
    const parts = parsed.pathname.replace(/^\/+/, "").split("/").map(decodeURIComponent);
    const cmd = parts.length === 1 && parts[0] === "" && init?.body ? JSON.parse(String(init.body)) as string[] : parts;
    const op = (cmd[0] ?? "").toUpperCase();
    if (op === "GET") return new Response(JSON.stringify({ result: store.get(cmd[1]) ?? null }), { status: 200 });
    if (op === "SET") {
      store.set(cmd[1], String(cmd[2] ?? ""));
      return new Response(JSON.stringify({ result: "OK" }), { status: 200 });
    }
    return new Response(JSON.stringify({ result: null }), { status: 200 });
  }) as typeof fetch;
  return {
    setJson(key: string, value: unknown) { store.set(key, JSON.stringify(value)); },
    restore() { globalThis.fetch = origFetch; },
  };
}

function seed(redis: ReturnType<typeof makeRedisMock>) {
  redis.setJson(accountKey(OWNER), { email: OWNER, name: "Trip Owner", passwordHash: "x", salt: "y", createdAt: "2026-01-01T00:00:00.000Z" });
  redis.setJson(accountKey(TRAV_A), { email: TRAV_A, name: "Alice", passwordHash: "x", salt: "y", createdAt: "2026-01-01T00:00:00.000Z" });
  redis.setJson(accountKey(STRANGER), { email: STRANGER, name: "Stranger", passwordHash: "x", salt: "y", createdAt: "2026-01-01T00:00:00.000Z" });
  redis.setJson(dataKey(OWNER), {
    route: [], favorites: [], updatedAt: "2026-12-20T10:00:00.000Z", activeTripId: "trip-1",
    trips: [{
      id: "trip-1", name: "Rome Family", shareId: SHARE_I1, updatedAt: "2026-12-20T10:00:00.000Z",
      travelerShares: { "trav-a": DOOR_A },
      itinerary: { title: "Rome Family", startDate: "2027-06-13", endDate: "2027-06-20", activities: [], flights: [], lodging: [], travelers: [{ id: "trav-a", name: "Alice", email: TRAV_A }] },
    }],
  });
  redis.setJson(travelerShareKey(DOOR_A), { ownerEmail: OWNER, tripId: "trip-1", travelerId: "trav-a", invitedEmail: TRAV_A, personal: true });
  redis.setJson(shareKey(SHARE_I1), { ownerEmail: OWNER, kind: "client" });
}

function req(path: string, email?: string) {
  const headers = new Headers({ host: "www.whitegloveitineraries.com" });
  if (email) headers.set("cookie", accountCookieName() + "=" + createSessionCookie(email));
  return new Request(ORIGIN + path, { headers });
}

test("trip app light access decisions", async () => {
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  const prevCodes = process.env.WGI_TRAVELER_CODES;
  process.env.UPSTASH_REDIS_REST_URL = "https://mock-upstash.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token";
  process.env.WGI_TRAVELER_CODES = "1";
  const redis = makeRedisMock();
  seed(redis);
  try {
    assert.deepEqual(await decideTripApp(req("/i/12345678/app?lang=he")), { kind: "shell", lang: "he", sample: true });
    assert.deepEqual(await decideTripApp(req("/t/" + DOOR_A + "/app", TRAV_A)), { kind: "shell", lang: "en", sample: false });
    assert.deepEqual(await decideTripApp(req("/i/" + SHARE_I1 + "/app", OWNER)), { kind: "shell", lang: "en", sample: false });
    const signedOut = await decideTripApp(req("/t/" + DOOR_A + "/app"));
    assert.equal(signedOut.kind, "redirect");
    if (signedOut.kind === "redirect") assert.match(signedOut.location, /\/who/);
    assert.deepEqual(await decideTripApp(req("/t/" + DOOR_A + "/app", STRANGER)), { kind: "shell", lang: "en", sample: false, status: 404 });
    const rsc = new Request(ORIGIN + "/t/" + DOOR_A + "/app", { headers: { host: "www.whitegloveitineraries.com", rsc: "1" } });
    assert.deepEqual(await decideTripApp(rsc), { kind: "fallback" });
  } finally {
    redis.restore();
    if (prevUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL; else process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN; else process.env.UPSTASH_REDIS_REST_TOKEN = prevToken;
    if (prevCodes === undefined) delete process.env.WGI_TRAVELER_CODES; else process.env.WGI_TRAVELER_CODES = prevCodes;
  }
});
