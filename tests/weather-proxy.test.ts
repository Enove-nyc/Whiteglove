import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/weather/route";
import {
  MET_USER_AGENT,
  WEATHER_CREDIT,
  lookupForecast,
  metUrl,
  parsePoint,
  resetWeatherMemory,
  type ForecastStore,
  type StoredForecast,
} from "@/lib/weather-proxy";

/**
 * F-034: GET /api/weather?lat=&lon= — MET Norway proxy for the companion app.
 * Every upstream call here is mocked; nothing leaves the box.
 */

const MET_BODY = JSON.stringify({
  type: "Feature",
  properties: { meta: { updated_at: "2026-12-08T11:21:41Z" }, timeseries: [{ time: "2026-12-08T12:00:00Z", data: { instant: { details: { air_temperature: 1.9 } } } }] },
});
const LM = "Tue, 08 Dec 2026 12:22:05 GMT";
const T0 = Date.parse("Tue, 08 Dec 2026 12:48:14 GMT");
const EXPIRES = "Tue, 08 Dec 2026 12:52:39 GMT";

type Call = { url: string; headers: Record<string, string> };

function mockMet(responses: Array<() => Response>) {
  const calls: Call[] = [];
  const impl = async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    const next = responses.shift();
    if (!next) throw new Error("unexpected upstream call");
    return next();
  };
  return { impl, calls };
}

const ok200 = (expires = EXPIRES, body = MET_BODY) => () =>
  new Response(body, { status: 200, headers: { "content-type": "application/json", expires, "last-modified": LM } });
const notModified = (expires = EXPIRES) => () => new Response(null, { status: 304, headers: { expires, "last-modified": LM } });
const failing = (status: number) => () => new Response("nope", { status });

function memStore(name: ForecastStore["name"] = "redis"): ForecastStore & { data: Map<string, StoredForecast> } {
  const data = new Map<string, StoredForecast>();
  return { name, data, async get(k) { return data.get(k) ?? null; }, async put(k, v) { data.set(k, v); } };
}

const point = (lat: string, lon: string) => {
  const p = parsePoint(lat, lon);
  assert.ok(p.ok);
  return p;
};

beforeEach(() => {
  resetWeatherMemory();
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
});
afterEach(() => resetWeatherMemory());

describe("weather proxy: coordinates", () => {
  it("rounds to 4 decimals and keys by the rounded point", () => {
    assert.deepEqual(parsePoint("48.85661234", "2.3522555"), { ok: true, lat: "48.8566", lon: "2.3523", key: "48.8566,2.3523" });
    assert.deepEqual(parsePoint("40.7", "-74.00601"), { ok: true, lat: "40.7000", lon: "-74.0060", key: "40.7000,-74.0060" });
    assert.equal(parsePoint("-0.00001", "0").ok && (parsePoint("-0.00001", "0") as { lat: string }).lat, "0.0000");
  });

  it("rejects missing, non-numeric and out-of-range values", () => {
    for (const [lat, lon] of [[null, "1"], ["1", null], ["", "1"], ["abc", "1"], ["1e2", "1"], ["90.1", "0"], ["0", "180.5"], ["0", "-181"], ["NaN", "0"]]) {
      assert.equal(parsePoint(lat, lon).ok, false, `${lat},${lon}`);
    }
    assert.equal(parsePoint("90", "-180").ok, true);
  });

  it("builds the MET compact URL with 4 decimals", () => {
    assert.equal(metUrl("48.8566", "2.3523"), "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=48.8566&lon=2.3523");
  });
});

describe("weather proxy: caching and MET terms", () => {
  it("sends the identifying User-Agent and stores the copy until MET's Expires", async () => {
    const met = mockMet([ok200()]);
    const store = memStore();
    const r = await lookupForecast(point("48.8566", "2.3522"), { stores: [store], fetch: met.impl, now: T0 });
    assert.ok(r.ok);
    assert.equal(r.source, "upstream");
    assert.equal(r.value.body, MET_BODY);
    assert.equal(r.value.expiresAt, Date.parse(EXPIRES));
    assert.equal(met.calls.length, 1);
    assert.equal(met.calls[0].headers["user-agent"], MET_USER_AGENT);
    assert.equal(met.calls[0].url, metUrl("48.8566", "2.3522"));
    assert.equal(store.data.get("48.8566,2.3522")?.body, MET_BODY);
  });

  it("honors Expires: no upstream call while the copy is fresh, even from another store", async () => {
    const met = mockMet([ok200()]);
    const shared = memStore("redis");
    await lookupForecast(point("48.8566", "2.3522"), { stores: [shared], fetch: met.impl, now: T0 });
    // Another isolate/data center: empty faster layers, same shared store.
    for (let i = 0; i < 5; i++) {
      const r = await lookupForecast(point("48.8566", "2.3522"), { stores: [memStore("memory"), memStore("edge"), shared], fetch: met.impl, now: T0 + 60_000 });
      assert.ok(r.ok);
      assert.equal(r.source, "redis");
    }
    assert.equal(met.calls.length, 1);
  });

  it("nearby coordinates that round alike share one copy", async () => {
    const met = mockMet([ok200()]);
    const store = memStore();
    await lookupForecast(point("48.85661", "2.35221"), { stores: [store], fetch: met.impl, now: T0 });
    const r = await lookupForecast(point("48.85664", "2.35224"), { stores: [store], fetch: met.impl, now: T0 });
    assert.ok(r.ok && r.source === "redis");
    assert.equal(met.calls.length, 1);
  });

  it("after Expires, revalidates with If-Modified-Since; a 304 keeps the stored body and takes the new Expires", async () => {
    const later = "Tue, 08 Dec 2026 13:30:00 GMT";
    const met = mockMet([ok200(), notModified(later)]);
    const store = memStore();
    await lookupForecast(point("48.8566", "2.3522"), { stores: [store], fetch: met.impl, now: T0 });
    const after = Date.parse(EXPIRES) + 1000;
    const r = await lookupForecast(point("48.8566", "2.3522"), { stores: [store], fetch: met.impl, now: after });
    assert.ok(r.ok);
    assert.equal(r.source, "revalidated");
    assert.equal(r.value.body, MET_BODY);
    assert.equal(r.value.expiresAt, Date.parse(later));
    assert.equal(met.calls.length, 2);
    assert.equal(met.calls[1].headers["if-modified-since"], LM);
    assert.equal(store.data.get("48.8566,2.3522")?.expiresAt, Date.parse(later));
  });

  it("after Expires, a 200 replaces the stored copy", async () => {
    const newer = MET_BODY.replace("1.9", "3.1");
    const met = mockMet([ok200(), ok200(EXPIRES, newer)]);
    const store = memStore();
    await lookupForecast(point("48.8566", "2.3522"), { stores: [store], fetch: met.impl, now: T0 });
    const r = await lookupForecast(point("48.8566", "2.3522"), { stores: [store], fetch: met.impl, now: Date.parse(EXPIRES) + 1 });
    assert.ok(r.ok && r.value.body === newer);
  });

  it("serves the expired copy, marked stale, when MET fails", async () => {
    const met = mockMet([ok200(), failing(503)]);
    const store = memStore();
    await lookupForecast(point("48.8566", "2.3522"), { stores: [store], fetch: met.impl, now: T0 });
    const r = await lookupForecast(point("48.8566", "2.3522"), { stores: [store], fetch: met.impl, now: Date.parse(EXPIRES) + 1 });
    assert.ok(r.ok);
    assert.equal(r.source, "stale");
    assert.equal(r.value.body, MET_BODY);
  });

  it("fails only when MET fails and nothing is stored", async () => {
    const met = mockMet([failing(429)]);
    const r = await lookupForecast(point("1", "1"), { stores: [memStore()], fetch: met.impl, now: T0 });
    assert.deepEqual(r, { ok: false, upstreamStatus: 429 });
  });

  it("concurrent misses share one upstream call", async () => {
    let resolve!: (r: Response) => void;
    const calls: string[] = [];
    const slow = (url: string) => { calls.push(url); return new Promise<Response>((res) => { resolve = res; }); };
    const store = memStore();
    const a = lookupForecast(point("10", "10"), { stores: [store], fetch: slow, now: T0 });
    const b = lookupForecast(point("10", "10"), { stores: [store], fetch: slow, now: T0 });
    await new Promise((r) => setTimeout(r, 5));
    resolve(ok200()());
    const [ra, rb] = await Promise.all([a, b]);
    assert.ok(ra.ok && rb.ok);
    assert.equal(calls.length, 1);
  });

  it("uses a default freshness when MET sends no Expires", async () => {
    const met = mockMet([() => new Response(MET_BODY, { status: 200, headers: { "content-type": "application/json" } })]);
    const r = await lookupForecast(point("5", "5"), { stores: [memStore()], fetch: met.impl, now: T0 });
    assert.ok(r.ok);
    assert.equal(r.value.expiresAt, T0 + 30 * 60_000);
  });
});

describe("GET /api/weather", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => { globalThis.fetch = realFetch; });

  function routeMet(responses: Array<() => Response>) {
    const met = mockMet(responses);
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://api.met.no/")) return met.impl(url, init);
      throw new Error(`unexpected fetch ${url}`);
    }) as typeof fetch;
    return met;
  }

  // Route tests run on the real clock, so MET's Expires must be ahead of it.
  const future = () => new Date(Date.now() + 20 * 60_000).toUTCString();
  const req = (qs: string, headers: Record<string, string> = {}) => new NextRequest(`https://www.whitegloveitineraries.com/api/weather${qs}`, { headers });

  it("returns MET's JSON unchanged with public caching until Expires, Last-Modified and the credit", async () => {
    const expires = future();
    const met = routeMet([ok200(expires)]);
    const res = await GET(req("?lat=48.8566123&lon=2.3522111"));
    assert.equal(res.status, 200);
    assert.equal(await res.text(), MET_BODY);
    assert.match(met.calls[0].url, /lat=48\.8566&lon=2\.3522$/);
    const cc = res.headers.get("cache-control") ?? "";
    const maxAge = Number(/public, max-age=(\d+)/.exec(cc)?.[1]);
    assert.ok(maxAge > 0 && maxAge <= 30 * 60, cc);
    const exp = Date.parse(res.headers.get("expires") ?? "");
  // HTTP dates have one-second resolution.
  assert.ok(Math.abs(exp - Date.parse(expires)) < 1000, res.headers.get("expires") ?? "none");
    assert.equal(res.headers.get("last-modified"), LM);
    assert.equal(res.headers.get("x-weather-credit"), WEATHER_CREDIT);
    assert.equal(res.headers.get("content-type"), "application/json");
  });

  it("answers 304 to If-Modified-Since matching MET's Last-Modified", async () => {
    routeMet([ok200(future())]);
    const res = await GET(req("?lat=48.8566&lon=2.3522", { "if-modified-since": LM }));
    assert.equal(res.status, 304);
    assert.equal(await res.text(), "");
  });

  it("400 for bad coordinates, without calling MET", async () => {
    const met = routeMet([]);
    for (const qs of ["", "?lat=1", "?lat=abc&lon=2", "?lat=91&lon=0", "?lat=0&lon=181"]) {
      const res = await GET(req(qs));
      assert.equal(res.status, 400, qs);
      assert.equal((await res.json()).error, "invalid_coordinates");
      assert.equal(res.headers.get("cache-control"), "no-store");
    }
    assert.equal(met.calls.length, 0);
  });

  it("502 when MET fails and there is no earlier copy", async () => {
    routeMet([failing(500)]);
    const res = await GET(req("?lat=12&lon=34"));
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, "weather_unavailable");
  });

  it("429 after 60 requests a minute from one address", async () => {
    routeMet([ok200(future())]);
    const headers = { "cf-connecting-ip": "203.0.113.77" };
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await GET(req("?lat=48.8566&lon=2.3522", headers))).status;
    assert.equal(last, 429);
    const other = await GET(req("?lat=48.8566&lon=2.3522", { "cf-connecting-ip": "203.0.113.78" }));
    assert.equal(other.status, 200);
  });
});
