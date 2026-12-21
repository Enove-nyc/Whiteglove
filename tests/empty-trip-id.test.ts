import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { EMPTY_TRIP_ID_ERROR, tripIdFieldIsEmpty, tripParamIsEmpty } from "@/lib/trip-id-param";

describe("trip id sent but left empty", () => {
  it("?trip= present but empty or blank is empty; absent is not", () => {
    assert.equal(tripParamIsEmpty(new URL("https://x/a").searchParams), false);
    assert.equal(tripParamIsEmpty(new URL("https://x/a?trip=").searchParams), true);
    assert.equal(tripParamIsEmpty(new URL("https://x/a?trip=%20").searchParams), true);
    assert.equal(tripParamIsEmpty(new URL("https://x/a?trip=abc").searchParams), false);
    assert.equal(tripParamIsEmpty(new URL("https://x/a?trip=current").searchParams), false);
    assert.equal(tripParamIsEmpty(new URL("https://x/a?trip=abc&trip=").searchParams), true);
  });

  it("a body tripId that is an empty string is empty; missing or null is not", () => {
    assert.equal(tripIdFieldIsEmpty({ itinerary: {} }), false);
    assert.equal(tripIdFieldIsEmpty({ tripId: null }), false);
    assert.equal(tripIdFieldIsEmpty({ tripId: "" }), true);
    assert.equal(tripIdFieldIsEmpty({ tripId: "  " }), true);
    assert.equal(tripIdFieldIsEmpty({ tripId: "abc" }), false);
    assert.equal(tripIdFieldIsEmpty(null), false);
  });
});

describe("every per-trip route answers 400 for an empty trip id", () => {
  const routes = [
    "app/api/account/itinerary/route.ts",
    "app/api/account/packing/route.ts",
    "app/api/account/optimize/route.ts",
    "app/api/account/translate/route.ts",
    "app/api/account/activity/route.ts",
    "app/api/account/welcome-video/route.ts",
    "app/api/account/commissions/route.ts",
    "app/api/account/trip-activity/route.ts",
    "app/api/account/addons/route.ts",
    "app/api/account/payments/route.ts",
    "app/api/account/parties/route.ts",
    "app/api/account/proposal/route.ts",
    "app/api/account/client-form/route.ts",
  ];
  for (const path of routes) {
    it(path + " checks ?trip= before it looks the trip up", () => {
      const src = readFileSync(path, "utf8");
      const check = src.indexOf("tripParamIsEmpty(request.nextUrl.searchParams)");
      const read = src.search(/searchParams\.get\("trip"\)/);
      assert.ok(check > 0, "missing empty-trip check");
      assert.ok(read > check, "check must come before the trip is read");
      assert.match(src, /EMPTY_TRIP_ID_ERROR \}, \{ status: 400 \}/);
    });
  }
  it("the light path for /api/account/itinerary does the same for GET and POST", () => {
    const src = readFileSync("lib/light-itinerary-api.ts", "utf8");
    assert.match(src, /tripParamIsEmpty\(new URL\(request\.url\)\.searchParams\)\) return json\(\{ error: EMPTY_TRIP_ID_ERROR \}, 400\)/);
    assert.match(src, /tripIdFieldIsEmpty\(body\)\) return json\(\{ error: EMPTY_TRIP_ID_ERROR \}, 400\)/);
  });
  it("saving or sending with an empty body tripId is refused", () => {
    assert.match(readFileSync("app/api/account/itinerary/route.ts", "utf8"), /tripIdFieldIsEmpty\(body\)/);
    assert.match(readFileSync("app/api/account/itinerary/send/route.ts", "utf8"), /tripIdFieldIsEmpty\(body\)/);
  });
  it("the message is plain English", () => {
    assert.equal(EMPTY_TRIP_ID_ERROR, "Which trip? The trip id is empty.");
  });
});

describe("the light itinerary route, signed out", () => {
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
  it("still asks a signed-out caller to log in first", async () => {
    const { serveAccountItinerary } = await import("@/lib/light-itinerary-api");
    const res = await serveAccountItinerary(new Request("https://www.whitegloveitineraries.com/api/account/itinerary?trip="));
    assert.equal(res.status, 401);
  });
});
