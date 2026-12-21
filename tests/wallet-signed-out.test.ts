/**
 * Wallet API reports signed-out after data deletion (follow-up to PR #574 N2).
 * Runs the real GET /api/account/wallet handler with next/headers answered from
 * a test cookie and the account store answered by an in-memory fetch mock.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { NextRequest } from "next/server";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  if (request === "server-only") return path.join(__dirname, "helpers", "empty-module.cjs");
  if (request === "next/headers") return path.join(__dirname, "helpers", "next-headers-cookie.cjs");
  return resolveOriginal.call(this, request, ...rest);
};

const STORE = "https://mock-upstash.test";
const SCOPE = "a".repeat(64);
const EMAIL = "dana@example.com";
const g = globalThis as unknown as { __wgTestCookie?: string };

describe("GET /api/account/wallet after the account was deleted", () => {
  const saved: Record<string, string | undefined> = {};
  const keys = ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "WHITE_GLOVE_SESSION_SECRET", "MEDIA_STORE", "WGI_TRAVELER_CODES"];
  const realFetch = globalThis.fetch;
  const store = new Map<string, string>();
  let route: typeof import("../app/api/account/wallet/route");
  let core: typeof import("../lib/account-core");

  before(async () => {
    for (const k of keys) saved[k] = process.env[k];
    process.env.UPSTASH_REDIS_REST_URL = STORE;
    process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token";
    process.env.WHITE_GLOVE_SESSION_SECRET = "unit-test-secret";
    process.env.MEDIA_STORE = "r2";
    delete process.env.WGI_TRAVELER_CODES;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (!url.startsWith(STORE)) return realFetch(input, init);
      let cmd: string[];
      if (init?.body) cmd = JSON.parse(String(init.body)) as string[];
      else cmd = new URL(url).pathname.replace(/^\/+/, "").split("/").map(decodeURIComponent);
      const op = (cmd[0] ?? "").toUpperCase();
      const json = (result: unknown) => new Response(JSON.stringify({ result }), { status: 200 });
      if (op === "GET") return json(store.get(cmd[1]) ?? null);
      if (op === "EXISTS") return json(store.has(cmd[1]) ? 1 : 0);
      return json(null);
    }) as typeof fetch;
    core = await import("../lib/account-core");
    route = await import("../app/api/account/wallet/route");
  });

  after(() => {
    globalThis.fetch = realFetch;
    for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    delete g.__wgTestCookie;
  });

  const get = () => route.GET(new NextRequest("https://www.whitegloveitineraries.com/api/account/wallet?scope=" + SCOPE));
  const cleared = (r: Response) => r.headers.getSetCookie().filter((c) => c.startsWith(core.accountCookieName() + "="));

  test("a deleted account's old cookie gets signedIn false and the session cookie is cleared", async () => {
    store.clear(); // the account record is gone
    g.__wgTestCookie = core.createSessionCookie(EMAIL);
    const r = await get();
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { available: true, signedIn: false });
    const set = cleared(r);
    assert.equal(set.length, 1, "one Set-Cookie for the account cookie");
    assert.match(set[0], /Max-Age=0/i);
    assert.match(set[0], /Path=\//i);
  });

  test("the cookie is cleared with the same attributes /api/account/me uses", async () => {
    const { readFileSync } = await import("node:fs");
    const me = readFileSync("app/api/account/me/route.ts", "utf8").match(/response\.cookies\.set\(accountCookieName\(\), "", (\{[^}]*\})\)/)?.[1];
    const wallet = readFileSync("app/api/account/wallet/route.ts", "utf8").match(/gone\.cookies\.set\(accountCookieName\(\), "", (\{[^}]*\})\)/)?.[1];
    assert.ok(me);
    assert.equal(wallet, me);
  });

  test("a normal signed-in wallet GET is unchanged: signedIn true, files listed, no cookie cleared", async () => {
    store.clear();
    store.set(core.accountKey(EMAIL), JSON.stringify({ email: EMAIL, name: "Dana", createdAt: new Date().toISOString() }));
    g.__wgTestCookie = core.createSessionCookie(EMAIL);
    const r = await get();
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { available: true, signedIn: true, files: [] });
    assert.equal(cleared(r).length, 0);
  });

  test("no cookie: signedIn false and nothing to clear", async () => {
    store.clear();
    delete g.__wgTestCookie;
    const r = await get();
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { available: true, signedIn: false });
    assert.equal(cleared(r).length, 0);
  });
});
