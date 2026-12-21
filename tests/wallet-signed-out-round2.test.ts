/**
 * PR #576 follow-up round: old-style cookie upgrade never lands beside a
 * clearing Set-Cookie, and packing, optimize, translate, itinerary comments,
 * favorites, shared and votes GETs treat a deleted account's cookie as signed out.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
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
const SECRET = "unit-test-secret";
const EMAIL = "dana@example.com";
const SHARE = "share12345";
const g = globalThis as unknown as { __wgTestCookie?: string };
const legacy = (email: string) => encodeURIComponent(email) + "." + createHmac("sha256", SECRET).update(email).digest("base64url");
const read = (p: string) => readFileSync(p, "utf8");

describe("old-style cookie upgrade", () => {
  test("middleware no longer adds the upgrade; the Worker adds it only when the response does not set or clear the account cookie", () => {
    const mw = read("middleware.ts");
    assert.doesNotMatch(mw, /upgradedAccountCookie\(/);
    const worker = read("cloudflare-worker.ts");
    assert.match(worker, /if \(guard\.upgradeEmail && !responseSetsAccountCookie\(response\)\)/);
  });

  test("responseSetsAccountCookie sees a clearing cookie, with or without getSetCookie", async () => {
    const { responseSetsAccountCookie } = await import("../lib/account-session-revocation");
    const clearing = "white_glove_account=; Path=/; Max-Age=0";
    const a = new Response("{}", { headers: { "set-cookie": clearing } });
    assert.equal(responseSetsAccountCookie(a), true);
    // A Headers object without getSetCookie, as some runtimes expose it.
    const joined = { headers: { get: () => "other=1; Path=/, " + clearing } } as unknown as Response;
    assert.equal(responseSetsAccountCookie(joined), true);
    const none = { headers: { get: () => "other=1; Path=/, lang=he; Expires=Wed, 21 Oct 2026 07:28:00 GMT" } } as unknown as Response;
    assert.equal(responseSetsAccountCookie(none), false);
    assert.equal(responseSetsAccountCookie(new Response("{}")), false);
  });
});

type Handler = (request: NextRequest) => Promise<Response>;
const ROUTES: { name: string; load: () => Promise<{ GET: Handler }>; url: string; signedOut: string }[] = [
  { name: "/api/account/wallet", load: () => import("../app/api/account/wallet/route"), url: "/api/account/wallet?scope=" + "a".repeat(64), signedOut: "wallet" },
  { name: "/api/account/me", load: () => import("../app/api/account/me/route") as unknown as Promise<{ GET: Handler }>, url: "/api/account/me", signedOut: "me" },
  { name: "/api/account/packing", load: () => import("../app/api/account/packing/route"), url: "/api/account/packing", signedOut: "Please log in first." },
  { name: "/api/account/optimize", load: () => import("../app/api/account/optimize/route"), url: "/api/account/optimize", signedOut: "Please log in first." },
  { name: "/api/account/translate", load: () => import("../app/api/account/translate/route"), url: "/api/account/translate", signedOut: "Please log in first." },
  { name: "/api/account/itinerary/comments", load: () => import("../app/api/account/itinerary/comments/route"), url: "/api/account/itinerary/comments?share=" + SHARE, signedOut: "Please sign in first." },
  { name: "/api/account/itinerary/favorites", load: () => import("../app/api/account/itinerary/favorites/route") as unknown as Promise<{ GET: Handler }>, url: "/api/account/itinerary/favorites?share=" + SHARE, signedOut: "Please sign in first." },
  { name: "/api/account/itinerary/shared", load: () => import("../app/api/account/itinerary/shared/route") as unknown as Promise<{ GET: Handler }>, url: "/api/account/itinerary/shared?share=" + SHARE, signedOut: "Please sign in first." },
  { name: "/api/account/itinerary/votes", load: () => import("../app/api/account/itinerary/votes/route") as unknown as Promise<{ GET: Handler }>, url: "/api/account/itinerary/votes?share=" + SHARE, signedOut: "Please sign in first." },
];

describe("deleted account's old cookie on account GETs", () => {
  const keys = ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "WHITE_GLOVE_SESSION_SECRET", "MEDIA_STORE", "WGI_TRAVELER_CODES"];
  const saved: Record<string, string | undefined> = {};
  const realFetch = globalThis.fetch;
  const store = new Map<string, string>();
  let mode: "ok" | "outage" = "ok";
  let core: typeof import("../lib/account-core");
  const handlers = new Map<string, Handler>();

  before(async () => {
    for (const k of keys) saved[k] = process.env[k];
    process.env.UPSTASH_REDIS_REST_URL = STORE;
    process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token";
    process.env.WHITE_GLOVE_SESSION_SECRET = SECRET;
    process.env.MEDIA_STORE = "r2";
    delete process.env.WGI_TRAVELER_CODES;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (!url.startsWith(STORE)) return realFetch(input, init);
      if (mode === "outage") return new Response("unavailable", { status: 500 });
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
    for (const r of ROUTES) handlers.set(r.name, (await r.load()).GET);
  });

  after(() => {
    globalThis.fetch = realFetch;
    for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    delete g.__wgTestCookie;
  });

  const accountCookies = (r: Response) => r.headers.getSetCookie().filter((c) => c.startsWith(core.accountCookieName() + "="));
  const signIn = () => { store.set(core.accountKey(EMAIL), JSON.stringify({ email: EMAIL, name: "Dana", createdAt: new Date().toISOString() })); };

  for (const r of ROUTES) {
    const call = () => handlers.get(r.name)!(new NextRequest("https://www.whitegloveitineraries.com" + r.url));
    const isSignedOut = async (res: Response) => {
      const body = (await res.clone().json().catch(() => ({}))) as { signedIn?: boolean; sessionEmail?: unknown; error?: string };
      if (r.signedOut === "wallet") return res.status === 200 && body.signedIn === false;
      if (r.signedOut === "me") return res.status === 200 && body.signedIn === false && body.sessionEmail === null;
      return res.status === 401 && body.error === r.signedOut;
    };

    for (const kind of ["new-style", "old-style"] as const) {
      test(r.name + ": deleted account, " + kind + " cookie -> signed out and cookie cleared", async () => {
        mode = "ok"; store.clear();
        g.__wgTestCookie = kind === "old-style" ? legacy(EMAIL) : core.createSessionCookie(EMAIL);
        const res = await call();
        assert.equal(await isSignedOut(res), true, "signed-out answer, got " + res.status + " " + (await res.clone().text()));
        const set = accountCookies(res);
        assert.equal(set.length, 1);
        assert.match(set[0], /Max-Age=0/i);
      });
    }

    test(r.name + ": normal signed-in GET is not signed out and clears nothing", async () => {
      mode = "ok"; store.clear(); signIn();
      g.__wgTestCookie = core.createSessionCookie(EMAIL);
      const res = await call();
      assert.equal(await isSignedOut(res), false, "got " + res.status + " " + (await res.clone().text()));
      assert.equal(accountCookies(res).length, 0);
    });

    test(r.name + ": store outage never signs a visitor out or clears the cookie", async () => {
      mode = "outage"; store.clear();
      g.__wgTestCookie = core.createSessionCookie(EMAIL);
      const res = await call();
      const set = accountCookies(res);
      assert.equal(set.some((c) => /Max-Age=0/i.test(c)), false, "no clearing on outage");
      if (r.signedOut === "me") {
        const body = (await res.json()) as { signedIn?: boolean };
        assert.equal(body.signedIn, true);
      } else if (r.signedOut !== "wallet") {
        assert.notEqual(res.status, 401, "outage keeps the old behavior, got " + res.status);
      }
      mode = "ok";
    });
  }
});
