const NL = String.fromCharCode(10);
/**
 * Share and print render with no email of any person in the HTML.
 *
 * Renders the real share page and print page (server components plus the
 * serialized props of every client component) against an in-memory store,
 * signed out and as a signed-in traveler who is not the owner, and checks
 * that the full HTML contains no "@" except the fixed static strings below.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathnameContext, SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  if (request === "server-only") return path.join(__dirname, "helpers", "empty-module.cjs");
  if (request === "next/headers") return path.join(__dirname, "helpers", "next-headers-cookie.cjs");
  return resolveOriginal.call(this, request, ...rest);
};

const STORE = "https://mock-upstash.test";
const OWNER = "owner-person@example.com";
const TRAVELER = "traveler-person@example.com";
const OTHER = "other-traveler@example.com";
const SHARE = "shareEmailTst1";
const g = globalThis as unknown as { __wgTestCookie?: string };

/**
 * Fixed strings that legitimately contain "@" and hold no personal data:
 * CSS at-rules in inline styles, and React Flight references ("$@1") and
 * promise markers ("$undefined").
 */
const ALLOWED: RegExp[] = [
  /@(page|media|supports|font-face|keyframes|import|charset|layer|container|property)\b/g,
  /"\$@[0-9a-z]*"/g,
  /\$@[0-9a-f]+/g,
];

function leftoverAt(html: string): string[] {
  let s = html;
  for (const re of ALLOWED) s = s.replace(re, "");
  const out: string[] = [];
  let i = s.indexOf("@");
  while (i >= 0 && out.length < 8) {
    out.push(s.slice(Math.max(0, i - 60), i + 40));
    i = s.indexOf("@", i + 1);
  }
  return out;
}


const noop = () => {};
const router = { back: noop, forward: noop, refresh: noop, push: noop, replace: noop, prefetch: noop } as unknown as AppRouterInstance;

function withRouter(el: React.ReactNode) {
  return React.createElement(
    AppRouterContext.Provider,
    { value: router },
    React.createElement(
      PathnameContext.Provider,
      { value: "/i/" + SHARE },
      React.createElement(SearchParamsContext.Provider, { value: new URLSearchParams() as never }, el),
    ),
  );
}

/**
 * Every prop handed to every element in the rendered tree, including the
 * serialized props a client component receives, as JSON text. Functions are
 * skipped; the rest is what the browser gets.
 */
async function propsText(node: unknown, out: string[], seen = new Set<unknown>()): Promise<void> {
  if (node === null || node === undefined || typeof node !== "object") return;
  if (seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const n of node) await propsText(n, out, seen);
    return;
  }
  const el = node as { type?: unknown; props?: Record<string, unknown>; $$typeof?: unknown };
  if (el.props && typeof el.props === "object") {
    const { children, ...rest } = el.props;
    out.push(JSON.stringify(rest, (_k, v) => (typeof v === "function" ? undefined : v)) ?? "");
    await propsText(children, out, seen);
    if (typeof el.type === "function" && !(el.type as { prototype?: { isReactComponent?: unknown } }).prototype?.isReactComponent) {
      try {
        await propsText(await (el.type as (p: unknown) => unknown)(el.props), out, seen);
      } catch {
        // A client component that needs browser state: its own props are already recorded.
      }
    } else if (typeof el.type === "object" && el.type) {
      // forwardRef / memo wrappers
    }
  }
}

describe("share and print HTML holds no email of any person", () => {
  const saved: Record<string, string | undefined> = {};
  const keys = ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "WHITE_GLOVE_SESSION_SECRET"];
  const realFetch = globalThis.fetch;
  const store = new Map<string, string>();
  let share: typeof import("../app/i/[shareId]/page");
  let print: typeof import("../app/i/[shareId]/print/page");
  let core: typeof import("../lib/account-core");

  before(async () => {
    for (const k of keys) saved[k] = process.env[k];
    process.env.UPSTASH_REDIS_REST_URL = STORE;
    process.env.UPSTASH_REDIS_REST_TOKEN = "mock-token";
    process.env.WHITE_GLOVE_SESSION_SECRET = "unit-test-secret";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (!url.startsWith(STORE)) return new Response(JSON.stringify({ result: null }), { status: 200 });
      let cmd: string[];
      if (init?.body) {
        const parsed = JSON.parse(String(init.body));
        cmd = Array.isArray(parsed) ? (parsed as string[]) : [String(parsed)];
      } else cmd = new URL(url).pathname.replace(/^\/+/, "").split("/").map(decodeURIComponent);
      const op = (cmd[0] ?? "").toUpperCase();
      const json = (result: unknown) => new Response(JSON.stringify({ result }), { status: 200 });
      if (op === "GET") return json(store.get(cmd[1]) ?? null);
      if (op === "MGET") return json(cmd.slice(1).map((k) => store.get(k) ?? null));
      if (op === "EXISTS") return json(store.has(cmd[1]) ? 1 : 0);
      if (op === "SET") { store.set(cmd[1], String(cmd[2] ?? "")); return json("OK"); }
      if (op === "HGETALL") return json([]);
      if (op === "SMEMBERS" || op === "LRANGE" || op === "ZRANGE") return json([]);
      if (op === "PIPELINE") return json([]);
      return json(null);
    }) as typeof fetch;
    core = await import("../lib/account-core");
    share = await import("../app/i/[shareId]/page");
    print = await import("../app/i/[shareId]/print/page");

    store.set(core.accountKey(OWNER), JSON.stringify({ email: OWNER, name: "QA Organizer", passwordHash: "x", salt: "y", createdAt: "2026-01-01T00:00:00.000Z", verifiedAt: "2026-01-01T00:00:00.000Z" }));
    store.set(core.accountKey(TRAVELER), JSON.stringify({ email: TRAVELER, name: "Traveler Person", passwordHash: "x", salt: "y", createdAt: "2026-01-01T00:00:00.000Z", verifiedAt: "2026-01-01T00:00:00.000Z" }));
    store.set(core.dataKey(OWNER), JSON.stringify({
      route: [],
      favorites: [],
      updatedAt: "2026-12-01T00:00:00.000Z",
      activeTripId: "trip-1",
      trips: [{
        id: "trip-1",
        name: "Lake Test",
        shareId: SHARE,
        updatedAt: "2026-12-01T00:00:00.000Z",
        itinerary: {
          title: "Lake Test",
          startDate: "2027-03-01",
          endDate: "2027-03-03",
          flights: [], lodging: [], activities: [{ id: "a1", name: "Boat ride", date: "2027-03-02" }],
          travelers: [
            { id: "t0", name: "QA Organizer", email: OWNER, phone: "+15550000001" },
            { id: "t1", name: "Traveler Person", email: TRAVELER, phone: "+15550000002" },
            { id: "t2", name: "Other Traveler", email: OTHER },
          ],
        },
      }],
    }));
    store.set(core.shareKey(SHARE), JSON.stringify({ ownerEmail: OWNER }));
  });

  after(() => {
    globalThis.fetch = realFetch;
    for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    delete g.__wgTestCookie;
  });

  async function renderShare() {
    const el = await share.default({ params: Promise.resolve({ shareId: SHARE }) });
    const out: string[] = [renderToStaticMarkup(withRouter(el))];
    await propsText(el, out);
    return out.join(NL);
  }
  async function renderPrint() {
    const el = await print.default({ params: Promise.resolve({ shareId: SHARE }) });
    const out: string[] = [renderToStaticMarkup(withRouter(el))];
    await propsText(el, out);
    return out.join(NL);
  }

  const viewers: Array<[string, string | null]> = [["signed out", null], ["a non-owner traveler", TRAVELER]];
  for (const [who, email] of viewers) {
    it(`share page, ${who}, has no "@" outside fixed static strings`, async () => {
      if (email) g.__wgTestCookie = core.createSessionCookie(email); else delete g.__wgTestCookie;
      const html = await renderShare();
      assert.match(html, /Lake Test/, "the trip itself rendered");
      assert.deepEqual(leftoverAt(html), []);
    });
    it(`print page, ${who}, has no "@" outside fixed static strings`, async () => {
      if (email) g.__wgTestCookie = core.createSessionCookie(email); else delete g.__wgTestCookie;
      const html = await renderPrint();
      assert.match(html, /Lake Test/, "the trip itself rendered");
      assert.deepEqual(leftoverAt(html), []);
    });
  }

  it("the comments panel receives a boolean, never the owner email", async () => {
    delete g.__wgTestCookie;
    const html = await renderShare();
    assert.doesNotMatch(html, /owner-person/);
    assert.match(html, /viewerIsOwner/);
  });
});
