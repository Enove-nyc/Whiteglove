import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { isLightApiRequest, serveLightApi } from "@/lib/light-api";

/**
 * The busiest small API routes answered without Next (free plan, 10 ms of
 * CPU). They must answer exactly as app/api/<route>/route.ts does, and only
 * where that is certain.
 */
const WWW = "https://www.whitegloveitineraries.com";
const req = (url: string, init: RequestInit = {}) => new Request(url, init);

let saved: Record<string, string | undefined> = {};
beforeEach(() => {
  saved = { url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN };
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
});
afterEach(() => {
  if (saved.url !== undefined) process.env.UPSTASH_REDIS_REST_URL = saved.url;
  if (saved.token !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = saved.token;
});

describe("which requests are answered here", () => {
  it("the four routes, with their own methods, on www or a preview", () => {
    assert.equal(isLightApiRequest(req(`${WWW}/api/account/me`)), true);
    assert.equal(isLightApiRequest(req(`${WWW}/api/analytics`, { method: "POST", body: "{}" })), true);
    assert.equal(isLightApiRequest(req(`${WWW}/api/promotions?path=%2F`)), true);
    assert.equal(isLightApiRequest(req("https://web-x-whiteglove.whitegloveitineraries.workers.dev/api/airports")), true);
  });
  it("never: a signed-in /me, another method, another host, another route", () => {
    assert.equal(isLightApiRequest(req(`${WWW}/api/account/me`, { headers: { cookie: "a=1; white_glove_account=abc" } })), false, "the app reads their account");
    assert.equal(isLightApiRequest(req(`${WWW}/api/analytics`)), false);
    assert.equal(isLightApiRequest(req(`${WWW}/api/promotions`, { method: "POST" })), false);
    assert.equal(isLightApiRequest(req("https://book.whitegloveitineraries.com/api/airports")), false, "the booking host has its own gate");
    assert.equal(isLightApiRequest(req("https://whitegloveitineraries.com/api/account/me")), false, "the bare domain redirects to www");
    assert.equal(isLightApiRequest(req(`${WWW}/api/account/login`, { method: "POST" })), false);
  });
});

describe("the same answers as the routes", () => {
  it("/api/account/me signed out: the body the route sends, no-store", async () => {
    const res = await serveLightApi(req(`${WWW}/api/account/me`));
    assert.equal(res?.status, 200);
    assert.equal(await res?.text(), '{"signedIn":false,"sessionEmail":null,"account":null,"data":null,"plan":"free","paid":false}');
    assert.equal(res?.headers.get("cache-control"), "no-store, max-age=0");
    assert.equal(res?.headers.get("content-type"), "application/json");
    assert.equal(res?.headers.get("vary"), "rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch");
    assert.equal(res?.headers.get("x-content-type-options"), "nosniff");
  });
  it("/api/promotions with nothing stored: three empty slots", async () => {
    const res = await serveLightApi(req(`${WWW}/api/promotions?path=%2F`));
    assert.deepEqual(await res?.json(), { topBanner: null, popup: null, bottomBanner: null });
  });
  it("/api/airports with nothing stored: the empty edits, cached a minute", async () => {
    const res = await serveLightApi(req(`${WWW}/api/airports`));
    assert.deepEqual(await res?.json(), { airports: [], metros: [] });
    assert.equal(res?.headers.get("cache-control"), "public, max-age=60");
  });
  it("/api/analytics: ok for a page view, 400 for a bad body or an unknown type", async () => {
    const post = (body: string) => serveLightApi(req(`${WWW}/api/analytics`, { method: "POST", body, headers: { "content-type": "application/json" } }));
    assert.equal(await (await post('{"type":"page_view","value":"/"}'))?.text(), '{"ok":true}');
    assert.equal((await post("not json"))?.status, 400);
    assert.equal((await post('{"type":"nope"}'))?.status, 400);
    assert.equal((await post('{"type":"page_view"}'))?.status, 400);
    assert.equal((await post('{"type":"growth_event","value":"not-an-event"}'))?.status, 400);
  });
  it("/api/analytics: an advertisement's view or click is left to the app, uncounted", async () => {
    const post = (body: string) => serveLightApi(req(`${WWW}/api/analytics`, { method: "POST", body, headers: { "content-type": "application/json" } }));
    assert.equal(await post('{"type":"promotion_view","id":"p1"}'), null);
    assert.equal(await post('{"type":"promotion_click","id":"p1"}'), null);
    assert.doesNotMatch(readFileSync("lib/light-api.ts", "utf8"), /import\("\.\/admin-content"\)/);
  });
});

describe("kept in step with the routes", () => {
  it("every event type the analytics route accepts is handled here too", () => {
    const route = readFileSync("app/api/analytics/route.ts", "utf8");
    const light = readFileSync("lib/light-api.ts", "utf8");
    const types = [...route.matchAll(/body\.type === "([a-z_]+)"/g)].map((m) => m[1]);
    assert.ok(types.length >= 8);
    for (const type of types) {
      // Advertisement events go to the app (see the test above).
      if (type.startsWith("promotion_")) assert.match(light, new RegExp(`raw\\.type === "${type}"`), type);
      else assert.match(light, new RegExp(`body\\.type === "${type}"`), type);
    }
    assert.match(route, /limit: 600, windowSeconds: 60 \* 60/);
    assert.match(light, /limit: 600, windowSeconds: 60 \* 60/);
  });
  it("/me, promotions and airports call the same library functions", () => {
    assert.match(readFileSync("app/api/promotions/route.ts", "utf8"), /getPublicPromotionSlots\(path, device\)/);
    assert.match(readFileSync("app/api/airports/route.ts", "utf8"), /readAirportEdits\(\)[\s\S]*"public, max-age=60"/);
    const me = readFileSync("app/api/account/me/route.ts", "utf8");
    for (const key of ["signedIn", "sessionEmail", "account: summary", "data:", "plan,", "paid,", "no-store, max-age=0"]) assert.ok(me.includes(key), key);
  });
});
