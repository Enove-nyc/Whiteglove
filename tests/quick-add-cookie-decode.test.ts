import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createRequire } from "node:module";
import { signToken } from "@/lib/identity-crypto";
import { createAccountSession } from "@/lib/account-session";
import { handlePlacesSearch, handleQuickAddParse } from "@/lib/quick-add-routes";
import { resetLocalLimits } from "@/lib/quick-add-limits";
import { cookiesOf } from "@/lib/quick-add-auth";
import { decodeCookieValue, parseCookieHeader } from "@/lib/cookie-header";

// Quick add 401 hotfix: the Worker reads cookies before Next. Next decodes each
// value once, so the Worker must too, or the account cookie (email stored with
// encodeURIComponent, sent as %2540 for "@") never validates.

const require = createRequire(import.meta.url);
const nextCookie = require("next/dist/compiled/cookie") as { parse(h: string): Record<string, string> };

const realFetch = globalThis.fetch;
const savedEnv = { ...process.env };

const family = { group: "g1", member: "m1", owner: "owner@example.com", trip: "trip1", traveler: "tv1", tshare: "doorAAAAbbbb", share: "tripshare1234", via: "code", cv: "1" };
const store: Record<string, unknown> = {};
const hashFlat = (o: Record<string, string>) => Object.entries(o).flat();

beforeEach(() => {
  resetLocalLimits();
  process.env.WGI_TRAVELER_CODES = "1";
  process.env.GEMINI_API_KEY = "unit-test-key";
  process.env.UPSTASH_REDIS_REST_URL = "https://upstash.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "unit";
  process.env.WGI_IDENTITY_SECRET = "unit-identity-secret";
  process.env.WHITE_GLOVE_SESSION_SECRET = "unit-session-secret";
  for (const k of Object.keys(store)) delete store[k];
  store["fam:f1"] = hashFlat(family);
  store["member:g1:m1"] = JSON.stringify({ id: "m1", status: "active", cv: 1, role: "traveler" });
  store["share:othershare99"] = JSON.stringify({ ownerEmail: "someone@example.com" });
  store["share:tripshare1234"] = JSON.stringify({ ownerEmail: "owner@example.com" });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://upstash.test/pipeline")) {
      const cmds = JSON.parse(String(init?.body)) as string[][];
      return Response.json(cmds.map((c) => {
        if (c[0] === "HGETALL") return { result: store["fam:" + c[1].split(":").pop()] ?? [] };
        if (c[0] === "HGET") return { result: store["member:" + c[1].split(":").pop() + ":" + c[2]] ?? null };
        if (c[0] === "GET" && c[1].startsWith("white-glove:itinerary-share:")) return { result: store["share:" + c[1].split(":").pop()] ?? null };
        if (c[0] === "GET" && c[1].startsWith("white-glove:traveler-share:")) return { result: store["tshare:" + c[1].split(":").pop()] ?? null };
        return { result: null };
      }));
    }
    if (url.includes("generativelanguage.googleapis.com")) {
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ title: "Colosseum", type: "sight", date: "2027-03-01", startTime: "18:00", endTime: "", placeQuery: "Colosseum Rome", notes: "" }) }] } }] });
    }
    if (url.includes("nominatim.openstreetmap.org")) return Response.json([{ name: "Le Train Bleu", display_name: "Le Train Bleu, Paris", lat: "48.8448", lon: "2.3740" }]);
    throw new Error("unexpected fetch " + url);
  }) as typeof fetch;
  (globalThis as unknown as { caches?: unknown }).caches = undefined;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of ["WGI_TRAVELER_CODES", "GEMINI_API_KEY", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "WGI_IDENTITY_SECRET", "WHITE_GLOVE_SESSION_SECRET"]) {
    if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k];
  }
});

const token = (over: Record<string, unknown> = {}) => signToken("wgia1", { f: "f1", g: "g1", m: "m1", e: Math.floor(Date.now() / 1000) + 600, ...over });
const doorToken = () => signToken("wgiw1", { f: "f1", g: "g1", m: "m1" });
async function doorCookieName(door: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("door:" + door));
  return "white_glove_tm_" + Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 16);
}
/** As the browser sends it: the Set-Cookie value, which is already encodeURIComponent'd once more by the cookie serializer when it holds "%". */
// Next's cookie serializer percent-encodes the value, so "%40" in it goes out as "%2540".
const asBrowserSends = (setCookieValue: string) => encodeURIComponent(setCookieValue);

let n = 0;
async function parse(trip: string, headers: Record<string, string>) {
  const req = new Request("https://www.whitegloveitineraries.com/api/quick-add/parse", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ text: "Add Colosseum Monday 6pm", trip, start: "2027-03-01", end: "2027-03-07", today: "2027-03-01", timeZone: "Europe/Rome", locale: "en", eligibility: { ageConfirmed18: true, deviceRegion: "US", simCountry: "US" } }),
  });
  (req as Request & { cf?: unknown }).cf = { country: "US" };
  const res = await handleQuickAddParse(req);
  return { status: res.status, data: (await res.json()) as Record<string, unknown> };
}
async function places(headers: Record<string, string>) {
  resetLocalLimits();
  const res = await handlePlacesSearch(new Request("https://www.whitegloveitineraries.com/api/places/search?q=paris" + ++n, { headers }));
  return { status: res.status, data: (await res.json()) as Record<string, unknown> };
}

describe("cookie header decoding matches Next", () => {
  it("decodes once, keeps malformed values raw, first name wins, strips quotes", () => {
    const header = 'white_glove_account=owner%2540example.com.sig; bad=%E0%A4%A; pct=%; q="a%40b"; dup=first; dup=second; plain=abc; trail=%2';
    const ours = parseCookieHeader(header);
    const next = nextCookie.parse(header);
    for (const [k, v] of Object.entries(next)) assert.equal(ours.get(k), v, k);
    assert.equal(ours.size, Object.keys(next).length);
    assert.equal(ours.get("white_glove_account"), "owner%40example.com.sig");
    assert.equal(ours.get("bad"), "%E0%A4%A");
    assert.equal(ours.get("pct"), "%");
    assert.equal(decodeCookieValue("%ZZ"), "%ZZ");
    assert.deepEqual([...cookiesOf(header)], [...ours]);
    assert.equal(parseCookieHeader(null).size, 0);
  });
});

describe("quick add sign-in paths with cookies as the browser sends them", () => {
  it("account cookie: the double-encoded email validates for parse and places", async () => {
    const session = asBrowserSends(createAccountSession("owner@example.com"));
    assert.ok(session.includes("%2540"), "browser sends the email double-encoded");
    const cookie = "white_glove_account=" + session;
    assert.equal((await parse("tripshare1234", { cookie })).status, 200);
    assert.equal((await places({ cookie })).status, 200);
  });

  it("account cookie: a once-encoded value (as Next would hand it on) still validates", async () => {
    const cookie = "white_glove_account=" + decodeURIComponent(createAccountSession("owner@example.com"));
    assert.equal((await parse("tripshare1234", { cookie })).status, 200);
  });

  it("account cookie: another account's trip is 403, and a forged or malformed session is 401", async () => {
    const stranger = "white_glove_account=" + createAccountSession("stranger@example.com");
    assert.equal((await parse("tripshare1234", { cookie: stranger })).status, 403);
    const forged = "white_glove_account=" + createAccountSession("owner@example.com").replace(/\.[^.]+$/, ".AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    assert.equal((await parse("tripshare1234", { cookie: forged })).status, 401);
    assert.equal((await places({ cookie: forged })).status, 401);
    // A malformed percent sequence is kept raw (as Next does) and is not a valid session.
    const malformed = "white_glove_account=%E0%A4%A";
    assert.equal((await parse("tripshare1234", { cookie: malformed })).status, 401);
    assert.equal((await places({ cookie: malformed })).status, 401);
    assert.equal((await parse("tripshare1234", {})).status, 401);
  });

  it("door cookie: a personal-code traveler on this trip may parse and search; another trip is refused", async () => {
    const name = await doorCookieName("doorAAAAbbbb");
    const cookie = name + "=" + (await doorToken());
    assert.equal((await parse("doorAAAAbbbb", { cookie })).status, 200);
    assert.equal((await parse("tripshare1234", { cookie })).status, 200);
    assert.equal((await places({ cookie })).status, 200);
    assert.equal((await parse("othershare99", { cookie })).status, 403);
    const bad = name + "=wgiw1.abc.def";
    assert.equal((await parse("doorAAAAbbbb", { cookie: bad })).status, 401);
  });

  it("native app bearer: valid token works for parse and places; expired or other-trip is refused", async () => {
    const authorization = "Bearer " + (await token());
    assert.equal((await parse("doorAAAAbbbb", { authorization })).status, 200);
    assert.equal((await places({ authorization })).status, 200);
    assert.equal((await parse("othershare99", { authorization })).status, 403);
    const expired = "Bearer " + (await token({ e: 1 }));
    assert.equal((await parse("doorAAAAbbbb", { authorization: expired })).status, 401);
    assert.equal((await places({ authorization: expired })).status, 401);
  });
});
