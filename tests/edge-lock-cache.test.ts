import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { EDGE_LOCK_CACHE_MS, edgeLockedPaths, edgeSiteIsLocked, forgetEdgeLockCache } from "@/lib/edge-lock";

function setEnv(t: { after(fn: () => void): void }, settings: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(settings)) {
    const original = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
  }
}

function upstash(t: TestContext, values: Record<string, string | null>, calls: string[], fail = { on: false }) {
  setEnv(t, { UPSTASH_REDIS_REST_URL: "https://redis.example.com", UPSTASH_REDIS_REST_TOKEN: "test-local-only", SITE_LOCK_ENABLED: undefined });
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(String(url));
    if (fail.on) throw new Error("offline");
    const key = String(url).split("/get/")[1];
    return Response.json({ result: values[key] ?? null });
  });
  forgetEdgeLockCache();
  t.after(forgetEdgeLockCache);
}

test("the site lock and locked paths are read once per 30-60 s, not on every request", async (t) => {
  assert.ok(EDGE_LOCK_CACHE_MS >= 30_000 && EDGE_LOCK_CACHE_MS <= 60_000);
  const calls: string[] = [];
  const values: Record<string, string | null> = { "white-glove:site-lock": "off", "white-glove:locked-paths": JSON.stringify(["/booking"]) };
  upstash(t, values, calls);
  assert.equal(await edgeSiteIsLocked(), false);
  assert.deepEqual(await edgeLockedPaths(), ["/booking", "/book"]);
  assert.equal(await edgeSiteIsLocked(), false);
  assert.deepEqual(await edgeLockedPaths(), ["/booking", "/book"]);
  assert.equal(calls.length, 2, "two reads, then answered from memory");

  // A change in the admin shows once the kept answer runs out.
  values["white-glove:site-lock"] = "on";
  const realNow = Date.now;
  t.mock.method(Date, "now", () => realNow() + EDGE_LOCK_CACHE_MS + 1);
  assert.equal(await edgeSiteIsLocked(), true);
  assert.equal(calls.length, 3);
});

test("a failed read is never remembered, and SITE_LOCK_ENABLED locks at once", async (t) => {
  const calls: string[] = [];
  const fail = { on: true };
  upstash(t, { "white-glove:site-lock": "on" }, calls, fail);
  assert.equal(await edgeSiteIsLocked(), false);
  assert.deepEqual(await edgeLockedPaths(), []);
  fail.on = false;
  assert.equal(await edgeSiteIsLocked(), true, "asked again after a failure");
  process.env.SITE_LOCK_ENABLED = "true";
  assert.equal(await edgeSiteIsLocked(), true);
});
