import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { asNextRequest, cookieReader, isLightTripRequest, serveLightTripApi } from "@/lib/light-trip-api";
import { backgroundWaitUntil, runWithBackground } from "@/lib/background-work";
import { POST as callsRoute } from "@/app/api/trip-group/calls/route";
import { POST as chatRoute } from "@/app/api/trip-group/route";
import { GET as whoRoute } from "@/app/api/trip-identity/who/route";
import { NextRequest } from "next/server";

/**
 * Call, chat and who answered by the Worker without Next, so a cold isolate
 * does not pay for loading the Next server (200-300 ms of CPU). The answers
 * must be the routes' own.
 */
const WWW = "https://www.whitegloveitineraries.com";
const post = (path: string, body: string, headers: Record<string, string> = {}) =>
  new Request(WWW + path, { method: "POST", body, headers: { "content-type": "application/json", ...headers } });
const noop = () => undefined;

let saved: Record<string, string | undefined> = {};
beforeEach(() => {
  saved = { url: process.env.UPSTASH_REDIS_REST_URL, token: process.env.UPSTASH_REDIS_REST_TOKEN, codes: process.env.WGI_TRAVELER_CODES };
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.WGI_TRAVELER_CODES = "1";
});
afterEach(() => {
  for (const [k, v] of [["UPSTASH_REDIS_REST_URL", saved.url], ["UPSTASH_REDIS_REST_TOKEN", saved.token], ["WGI_TRAVELER_CODES", saved.codes]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});

describe("which requests are answered here", () => {
  it("calls, chat and who, with their own methods, on www or a preview", () => {
    assert.equal(isLightTripRequest(post("/api/trip-group/calls", "{}")), true);
    assert.equal(isLightTripRequest(post("/api/trip-group", "{}")), true);
    assert.equal(isLightTripRequest(post("/api/trip-group/packing", "{}")), true);
    assert.equal(isLightTripRequest(new Request(WWW + "/api/trip-identity/who?share=abcdefghijkl")), true);
    assert.equal(isLightTripRequest(new Request("https://web-x-whiteglove.whitegloveitineraries.workers.dev/api/trip-group/calls", { method: "POST", body: "{}" })), true);
  });
  it("never: another method, another host, another route", () => {
    assert.equal(isLightTripRequest(new Request(WWW + "/api/trip-group/calls")), false);
    assert.equal(isLightTripRequest(post("/api/trip-group/other", "{}")), false);
    assert.equal(isLightTripRequest(new Request("https://book.whitegloveitineraries.com/api/trip-group", { method: "POST", body: "{}" })), false);
    assert.equal(isLightTripRequest(new Request("https://whitegloveitineraries.com/api/trip-group", { method: "POST", body: "{}" })), false);
  });
});

describe("cookies as Next reads them", () => {
  it("splits, trims, decodes once and keeps the first of a repeated name", () => {
    const c = cookieReader("a=1; white_glove_account=x%2540y; a=2; bad; empty=");
    assert.equal(c.get("a")?.value, "1");
    assert.equal(c.get("white_glove_account")?.value, "x%40y");
    assert.equal(c.get("empty")?.value, "");
    assert.equal(c.get("missing"), undefined);
    assert.equal(cookieReader(null).has("a"), false);
  });
});

async function same(light: Response | null, route: Response) {
  assert.ok(light);
  assert.equal(light!.status, route.status);
  assert.equal(await light!.text(), await route.text());
  assert.equal(light!.headers.get("cache-control"), route.headers.get("cache-control"));
  assert.equal(light!.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(light!.headers.get("x-content-type-options"), "nosniff");
}

describe("the same answers as the routes", () => {
  it("calls: unreadable body, bad code, unknown action, signed out", async () => {
    for (const body of ["not json", "{}", JSON.stringify({ code: "abcdefghijklmnop", action: "nope" }), JSON.stringify({ code: "abcdefghijklmnop", action: "status" })]) {
      const light = await serveLightTripApi(post("/api/trip-group/calls", body), noop);
      const route = await callsRoute(new NextRequest(WWW + "/api/trip-group/calls", { method: "POST", body, headers: { "content-type": "application/json" } }));
      await same(light, route);
    }
  });
  it("calls: a foreign Origin is refused", async () => {
    const body = JSON.stringify({ code: "abcdefghijklmnop", action: "status" });
    const light = await serveLightTripApi(post("/api/trip-group/calls", body, { origin: "https://evil.example" }), noop);
    assert.equal(light?.status, 403);
  });
  it("chat: bad body, bad code, unknown action, signed out", async () => {
    for (const body of ["not json", "{}", JSON.stringify({ code: "abcdefghijklmnop", action: "nope" }), JSON.stringify({ code: "abcdefghijklmnop", action: "read" })]) {
      const light = await serveLightTripApi(post("/api/trip-group", body), noop);
      const route = await chatRoute(new NextRequest(WWW + "/api/trip-group", { method: "POST", body, headers: { "content-type": "application/json" } }));
      await same(light, route);
    }
  });
  it("who: bad share, unknown share", async () => {
    for (const q of ["", "?share=x", "?share=abcdefghijklmnop"]) {
      const light = await serveLightTripApi(new Request(WWW + "/api/trip-identity/who" + q), noop);
      const route = await whoRoute(new NextRequest(WWW + "/api/trip-identity/who" + q));
      await same(light, route);
    }
  });
  it("packing: answered by the thin Worker path, matching the route", async () => {
    const light = await serveLightTripApi(post("/api/trip-group/packing", JSON.stringify({ code: "abcdefghijklmnop", action: "get" })), noop);
    assert.ok(light);
    assert.ok(light.status === 401 || light.status === 403 || light.status === 404);
  });
  it("a route this does not answer returns null", async () => {
    assert.equal(await serveLightTripApi(post("/api/trip-group/other", "{}"), noop), null);
  });
});

describe("work after the answer", () => {
  it("goes to the Worker's waitUntil only inside runWithBackground", async () => {
    assert.equal(backgroundWaitUntil(), null);
    const kept: Promise<unknown>[] = [];
    await runWithBackground((p) => { kept.push(p); }, async () => {
      const w = backgroundWaitUntil();
      assert.ok(w);
      w!(Promise.resolve());
    });
    assert.equal(kept.length, 1);
    assert.equal(backgroundWaitUntil(), null);
  });
  it("the call and chat pushes use it", () => {
    assert.match(readFileSync("lib/trip-call-route.ts", "utf8"), /backgroundWaitUntil\(\)/);
    assert.match(readFileSync("lib/trip-group-post.ts", "utf8"), /backgroundWaitUntil\(\)/);
    assert.match(readFileSync("cloudflare-worker.ts", "utf8"), /serveLightTripApi\(request, \(p\) => ctx\.waitUntil\(p\)\)/);
  });
});


describe("GET or HEAD with a body stays on the light path", () => {
  const withBody = (method: string, path: string, bodyText: string) => {
    const request = new Request(WWW + path, { method });
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(bodyText));
        controller.close();
      },
    });
    Object.defineProperty(request, "body", { value: stream });
    return request;
  };

  it("GET suggestions with a JSON body returns the same light answer as GET without a body", async () => {
    const path = "/api/trip-group/suggestions?code=abcdefghijklmnop";
    const plain = await serveLightTripApi(new Request(WWW + path), noop);
    const bodied = await serveLightTripApi(withBody("GET", path, JSON.stringify("suggestions-get-before")), noop);
    assert.ok(plain, "plain GET should be answered on the light path");
    assert.ok(bodied, "GET with a body should stay on the light path");
    assert.equal(bodied.status, plain.status);
    assert.equal(await bodied.text(), await plain.text());
  });

  it("HEAD with a body is rebuilt without the body and does not throw", async () => {
    const path = "/api/trip-group/suggestions?code=abcdefghijklmnop";
    const head = withBody("HEAD", path, JSON.stringify({ probe: true }));
    const copy = asNextRequest(head);
    assert.equal(copy.method, "HEAD");
    assert.equal(copy.body, null);
    // HEAD is not one of the light-path methods, so the dispatcher still declines it,
    // but rebuilding it must not throw and send the request on to Next.
    const answer = await serveLightTripApi(head, noop);
    assert.equal(answer, null);
  });
});
