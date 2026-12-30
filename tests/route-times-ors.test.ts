import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST } from "../app/api/route-times/route";

const ORS = "https://api.heigit.org/openrouteservice/v2/directions/driving-car/json";

function request(chains: string[][]) {
  return new NextRequest("https://www.whitegloveitineraries.com/api/route-times", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chains }),
  });
}

test("route-times returns OpenRouteService durations and never calls Google", async () => {
  const previous = process.env.ORS_API_KEY;
  const previousConfig = process.env.WGI_CONFIG;
  process.env.ORS_API_KEY = "test-key";
  delete process.env.WGI_CONFIG;
  const original = globalThis.fetch;
  const called: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    called.push(url);
    if (url.includes("routes.googleapis.com") || url.includes("computeRoutes")) {
      throw new Error("Google Routes must not be called");
    }
    if (url === ORS) {
      return Response.json({ routes: [{ segments: [{ duration: 600 }] }] });
    }
    return new Response(JSON.stringify({ result: null }), { status: 200 });
  }) as typeof fetch;
  try {
    const res = await POST(request([["41.1000, 12.1000", "41.2000, 12.2000"]]));
    const body = await res.json() as { times: Record<string, number>; sources: Record<string, string>; engine: string | null; partial?: boolean };
    assert.equal(res.status, 200);
    assert.equal(body.engine, "ors");
    assert.equal(body.sources["41.1000, 12.1000>41.2000, 12.2000"], "ors");
    assert.equal(body.times["41.1000, 12.1000>41.2000, 12.2000"], 20);
    assert.equal(body.partial, false);
    assert.equal(called.some((url) => url.includes("googleapis.com") || url.includes("computeRoutes")), false);
    assert.equal(called.includes(ORS), true);
  } finally {
    globalThis.fetch = original;
    if (previous === undefined) delete process.env.ORS_API_KEY;
    else process.env.ORS_API_KEY = previous;
    if (previousConfig === undefined) delete process.env.WGI_CONFIG;
    else process.env.WGI_CONFIG = previousConfig;
  }
});

test("route-times reports partial when OpenRouteService fails", async () => {
  const previous = process.env.ORS_API_KEY;
  const previousConfig = process.env.WGI_CONFIG;
  process.env.ORS_API_KEY = "test-key";
  delete process.env.WGI_CONFIG;
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("routes.googleapis.com") || url.includes("computeRoutes")) {
      throw new Error("Google Routes must not be called");
    }
    if (url === ORS) return new Response("no", { status: 503 });
    return new Response(JSON.stringify({ result: null }), { status: 200 });
  }) as typeof fetch;
  try {
    const res = await POST(request([["42.1000, 13.1000", "42.2000, 13.2000"]]));
    const body = await res.json() as { times: Record<string, number>; engine: string | null; partial?: boolean };
    assert.equal(res.status, 200);
    assert.deepEqual(body.times, {});
    assert.equal(body.engine, null);
    assert.equal(body.partial, true);
  } finally {
    globalThis.fetch = original;
    if (previous === undefined) delete process.env.ORS_API_KEY;
    else process.env.ORS_API_KEY = previous;
    if (previousConfig === undefined) delete process.env.WGI_CONFIG;
    else process.env.WGI_CONFIG = previousConfig;
  }
});

test("route-times source no longer names Google Routes", async () => {
  const fs = await import("node:fs");
  const route = fs.readFileSync(new URL("../app/api/route-times/route.ts", import.meta.url), "utf8");
  const handler = fs.readFileSync(new URL("../lib/route-times-handler.ts", import.meta.url), "utf8");
  assert.equal(route.includes("routes.googleapis.com"), false);
  assert.equal(handler.includes("routes.googleapis.com"), false);
  assert.equal(handler.includes("computeRoutes"), false);
  assert.equal(handler.includes("orsChainCached"), true);
  assert.equal(route.includes("answerRouteTimes"), true);
});
