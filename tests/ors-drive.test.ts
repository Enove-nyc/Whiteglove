import assert from "node:assert/strict";
import test from "node:test";
import { orsCacheKey, orsChain } from "../lib/ors-drive";

const chain = [
  { lat: 40.641311, lng: -73.778139 },
  { lat: 45.630001, lng: 8.728111 },
];

test("ORS cache key rounds coordinates to 4 decimals", () => {
  assert.equal(orsCacheKey(chain), "drive:ors:40.6413,-73.7781;45.6300,8.7281");
});

test("missing ORS key returns null without calling the network", async () => {
  const previous = process.env.ORS_API_KEY;
  const previousConfig = process.env.WGI_CONFIG;
  delete process.env.ORS_API_KEY;
  delete process.env.WGI_CONFIG;
  const original = globalThis.fetch;
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    return new Response("no", { status: 500 });
  }) as typeof fetch;
  try {
    assert.equal(await orsChain(chain), null);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = original;
    if (previous !== undefined) process.env.ORS_API_KEY = previous;
    if (previousConfig !== undefined) process.env.WGI_CONFIG = previousConfig;
  }
});

test("ORS 429 falls back to null", async () => {
  process.env.ORS_API_KEY = "test-key";
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "https://api.heigit.org/openrouteservice/v2/directions/driving-car/json") return new Response("quota", { status: 429 });
    if (url.includes("api.openrouteservice.org")) throw new Error("deprecated OpenRouteService host");
    return new Response(JSON.stringify({ result: null }), { status: 200 });
  }) as typeof fetch;
  try {
    assert.equal(await orsChain([{ lat: 1.11111, lng: 2.22222 }, { lat: 3.33333, lng: 4.44444 }]), null);
  } finally {
    globalThis.fetch = original;
    delete process.env.ORS_API_KEY;
  }
});

test("ORS segments become minutes", async () => {
  process.env.ORS_API_KEY = "test-key";
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url === "https://api.heigit.org/openrouteservice/v2/directions/driving-car/json") {
      return Response.json({ routes: [{ segments: [{ duration: 600 }, { duration: 120 }] }] });
    }
    if (url.includes("api.openrouteservice.org")) throw new Error("deprecated OpenRouteService host");
    return new Response(JSON.stringify({ result: null }), { status: 200 });
  }) as typeof fetch;
  try {
    const minutes = await orsChain([
      { lat: 10.1, lng: 20.2 },
      { lat: 11.1, lng: 21.2 },
      { lat: 12.1, lng: 22.2 },
    ]);
    assert.deepEqual(minutes, [10, 2]);
  } finally {
    globalThis.fetch = original;
    delete process.env.ORS_API_KEY;
  }
});

test("directions use the HeiGIT OpenRouteService host", async () => {
  const fs = await import("node:fs");
  const source = fs.readFileSync(new URL("../lib/ors-drive.ts", import.meta.url), "utf8");
  assert.match(source, /https:\/\/api\.heigit\.org\/openrouteservice\/v2\/directions\/driving-car\/json/);
  assert.equal(source.includes("api.openrouteservice.org"), false);
});

test("route-times no longer calls the OSRM demo server", async () => {
  const fs = await import("node:fs");
  const source = fs.readFileSync(new URL("../lib/route-times-handler.ts", import.meta.url), "utf8") + fs.readFileSync(new URL("../app/api/route-times/route.ts", import.meta.url), "utf8");
  assert.equal(source.includes("router.project-osrm.org"), false);
  assert.equal(source.includes("orsChainCached"), true);
});
