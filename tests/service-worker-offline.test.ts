import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";

/**
 * The offline service worker, run for real.
 *
 * public/sw.js is loaded into a sandbox with an in-memory Cache API and a
 * scripted network, and its install, activate, fetch and message handlers are
 * driven the way a browser would drive them. Covers BUG-005 (empty install),
 * BUG-006 (trip opened in-app not kept), BUG-007 (5xx / 1102 not treated as a
 * failure) and the cache-safety rules around them.
 */

const SOURCE = readFileSync("public/sw.js", "utf8");
const ORIGIN = "https://www.whitegloveitineraries.com";
const abs = (u: string) => new URL(u, ORIGIN).href;
const keyOf = (r: unknown) => abs(typeof r === "string" ? r : (r as { url: string }).url);

class FakeCache {
  entries = new Map<string, Response>();
  failPut = false;
  async put(req: unknown, res: Response) {
    if (this.failPut) throw new Error("QuotaExceededError");
    this.entries.set(keyOf(req), res);
  }
  async match(req: unknown) {
    const r = this.entries.get(keyOf(req));
    return r ? r.clone() : undefined;
  }
  async keys() {
    return [...this.entries.keys()].map((u) => new Request(u));
  }
  async delete(req: unknown) {
    return this.entries.delete(keyOf(req));
  }
  paths() {
    return [...this.entries.keys()].map((u) => new URL(u).pathname + new URL(u).search);
  }
}

class FakeCaches {
  stores = new Map<string, FakeCache>();
  failPut = false;
  async open(name: string) {
    if (!this.stores.has(name)) this.stores.set(name, new FakeCache());
    const c = this.stores.get(name)!;
    c.failPut = this.failPut;
    return c;
  }
  async keys() {
    return [...this.stores.keys()];
  }
  async delete(name: string) {
    return this.stores.delete(name);
  }
  async match(req: unknown) {
    for (const c of this.stores.values()) {
      const r = await c.match(req);
      if (r) return r;
    }
    return undefined;
  }
}

type Route = (url: URL, init?: RequestInit) => Response | Promise<Response>;

function basic(body: string, status = 200, type = "text/html"): Response {
  const res = new Response(status === 204 ? null : body, { status, headers: { "content-type": type } });
  Object.defineProperty(res, "type", { value: "basic", configurable: true });
  return res;
}
const cf1102 = () => basic("<h1>Error 1102</h1><p>Worker exceeded resource limits</p>", 503);

function load(route: Route) {
  const handlers: Record<string, (e: unknown) => void> = {};
  const fetched: string[] = [];
  const caches = new FakeCaches();
  let offline = false;
  class SWRequest extends Request {
    constructor(input: RequestInfo | URL, init?: RequestInit) {
      super(typeof input === "string" ? abs(input) : input, init);
    }
  }
  const fetch = async (input: unknown, init?: RequestInit) => {
    const url = new URL(keyOf(input));
    fetched.push(url.pathname + url.search);
    if (offline) throw new TypeError("Failed to fetch");
    return route(url, init);
  };
  const self = {
    location: new URL(ORIGIN + "/sw.js"),
    addEventListener: (type: string, fn: (e: unknown) => void) => (handlers[type] = fn),
    skipWaiting: () => {},
    clients: { claim: async () => {} },
    registration: { showNotification: async () => {} },
  };
  runInNewContext(SOURCE, {
    self, caches, fetch, Request: SWRequest, Response, Headers, URL, console,
    setTimeout: (fn: () => void) => setImmediate(fn),
  });
  async function lifecycle(type: "install" | "activate") {
    const waits: Promise<unknown>[] = [];
    handlers[type]({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    return Promise.all(waits);
  }
  async function request(path: string, opts: { navigate?: boolean; destination?: string } = {}) {
    const waits: Promise<unknown>[] = [];
    let responded: Promise<Response> | undefined;
    const req = opts.navigate
      ? { url: abs(path), method: "GET", mode: "navigate", destination: "document" }
      : Object.assign(new Request(abs(path)), {});
    if (!opts.navigate && opts.destination) Object.defineProperty(req, "destination", { value: opts.destination });
    handlers.fetch({ request: req, respondWith: (p: Promise<Response>) => (responded = p), waitUntil: (p: Promise<unknown>) => waits.push(p) });
    const res = responded ? await responded : undefined;
    await Promise.all(waits);
    await new Promise((r) => setImmediate(r));
    return res;
  }
  async function message(data: unknown) {
    const waits: Promise<unknown>[] = [];
    let reply: unknown;
    handlers.message({ data, ports: [{ postMessage: (p: unknown) => (reply = p) }], waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    // Posted from the sandbox's realm; compare as plain data.
    return reply === undefined ? undefined : JSON.parse(JSON.stringify(reply));
  }
  return { caches, fetched, lifecycle, request, message, setOffline: (v: boolean) => (offline = v) };
}

const OFFLINE_HTML = '<html><link rel="stylesheet" href="/_next/static/css/app.css"><script src="/_next/static/chunks/main.js"></script>You are offline</html>';
const TRIP_HTML = '<html><script src="/_next/static/chunks/trip.js"></script><script src="/_next/static/chunks/main.js"></script>Your trip</html>';
function site(overrides: Record<string, () => Response> = {}): Route {
  return (url) => {
    const o = overrides[url.pathname];
    if (o) return o();
    if (url.pathname === "/offline") return basic(OFFLINE_HTML);
    if (url.pathname.startsWith("/_next/static/")) return basic("/* code */", 200, "text/javascript");
    if (url.pathname.endsWith(".png")) return basic("png", 200, "image/png");
    if (/^\/(i|t)\/[^/]+\/app$/.test(url.pathname)) return basic(TRIP_HTML);
    return basic(`<html>page ${url.pathname}</html>`);
  };
}

describe("install never leaves an empty cache (BUG-005)", () => {
  it("each entry is fetched on its own and retried; a 1102 on / and /offline still leaves an offline page", async () => {
    const sw = load(site({ "/": cf1102, "/offline": cf1102 }));
    await sw.lifecycle("install");
    const cache = sw.caches.stores.get("wg-cache-v10")!;
    assert.deepEqual(sw.fetched.filter((p) => p === "/offline").length, 3, "three attempts at /offline");
    assert.ok(cache.paths().includes("/icon-192.png") && cache.paths().includes("/icon-512.png"), "the entries that worked are kept");
    const shell = await cache.match("/offline");
    assert.ok(shell, "an offline page is always present");
    assert.equal(shell!.headers.get("x-wg-offline-shell"), "built-in");
    assert.match(await shell!.text(), /You're offline/);
  });

  it("a retry that succeeds caches the real /offline page and the static files it needs", async () => {
    let failures = 2;
    const sw = load(site({ "/offline": () => (failures-- > 0 ? cf1102() : basic(OFFLINE_HTML)) }));
    await sw.lifecycle("install");
    const cache = sw.caches.stores.get("wg-cache-v10")!;
    assert.match(await (await cache.match("/offline"))!.text(), /You are offline/);
    assert.ok(cache.paths().includes("/_next/static/css/app.css"), "its stylesheet is cached so it is not unstyled offline");
    assert.ok(cache.paths().includes("/_next/static/chunks/main.js"));
  });

  it("an older cache's /offline is borrowed before the built-in shell", async () => {
    const sw = load(site({ "/offline": cf1102 }));
    (await sw.caches.open("wg-cache-v9")).entries.set(abs("/offline"), basic("<html>v9 offline</html>"));
    await sw.lifecycle("install");
    assert.match(await (await sw.caches.stores.get("wg-cache-v10")!.match("/offline"))!.text(), /v9 offline/);
  });

  it("if storage refuses even the shell, install fails so the previous worker stays", async () => {
    const sw = load(site());
    sw.caches.failPut = true;
    await assert.rejects(sw.lifecycle("install"));
  });

  it("a redirect (signed in, / goes to /app) is skipped, not retried or cached", async () => {
    const redirect = () => { const r = basic("", 200); Object.defineProperty(r, "type", { value: "opaqueredirect" }); Object.defineProperty(r, "status", { value: 0 }); return r; };
    const sw = load(site({ "/": redirect }));
    await sw.lifecycle("install");
    assert.equal(sw.fetched.filter((p) => p === "/").length, 1);
    assert.ok(!sw.caches.stores.get("wg-cache-v10")!.paths().includes("/"));
  });

  it("missing entries are topped up after the next successful navigation", async () => {
    let down = true;
    const sw = load(site({ "/": () => (down ? cf1102() : basic("<html>home</html>")), "/offline": () => (down ? cf1102() : basic(OFFLINE_HTML)) }));
    await sw.lifecycle("install");
    down = false;
    await sw.request("/destinations", { navigate: true });
    const cache = sw.caches.stores.get("wg-cache-v10")!;
    assert.ok(cache.paths().includes("/"));
    assert.equal((await cache.match("/offline"))!.headers.get("x-wg-offline-shell"), null, "the real page replaced the shell");
  });
});

describe("offline navigation always gets a page", () => {
  it("an unknown page offline gets /offline, never null", async () => {
    const sw = load(site());
    await sw.lifecycle("install");
    sw.setOffline(true);
    const res = await sw.request("/somewhere-new", { navigate: true });
    assert.ok(res);
    assert.match(await res!.text(), /You are offline/);
  });

  it("with nothing cached at all, the built-in shell answers", async () => {
    const sw = load(site());
    sw.setOffline(true);
    const res = await sw.request("/i/12345678/app", { navigate: true });
    assert.equal(res!.headers.get("x-wg-offline-shell"), "built-in");
  });

  it("a subresource miss offline is a clean network error, not undefined", async () => {
    const sw = load(site());
    sw.setOffline(true);
    const res = await sw.request("/_next/static/chunks/never.js", { destination: "script" });
    assert.equal(res!.type, "error");
  });
});

describe("5xx and Cloudflare 1102 count as failures (BUG-007)", () => {
  it("a cached trip page wins over a 503", async () => {
    let up = true;
    const sw = load(site({ "/i/ABC123/app": () => (up ? basic(TRIP_HTML) : cf1102()) }));
    await sw.request("/i/ABC123/app", { navigate: true });
    up = false;
    const res = await sw.request("/i/ABC123/app", { navigate: true });
    assert.equal(res!.status, 200);
    assert.match(await res!.text(), /Your trip/);
  });

  it("with no cached copy the server's own answer is passed on (online, so not 'offline')", async () => {
    const sw = load(site({ "/i/NOPE/app": cf1102 }));
    const res = await sw.request("/i/NOPE/app", { navigate: true });
    assert.equal(res!.status, 503);
  });

  it("a 503 is never stored over a good copy", async () => {
    let up = true;
    const sw = load(site({ "/i/ABC123/app": () => (up ? basic(TRIP_HTML) : cf1102()) }));
    await sw.request("/i/ABC123/app", { navigate: true });
    up = false;
    await sw.request("/i/ABC123/app", { navigate: true });
    assert.match(await (await sw.caches.stores.get("wg-cache-v10")!.match("/i/ABC123/app"))!.text(), /Your trip/);
  });

  it("app code: a 5xx falls back to the cached chunk", async () => {
    let up = true;
    const sw = load(site({ "/_next/static/chunks/a.js": () => (up ? basic("ok", 200, "text/javascript") : cf1102()) }));
    await sw.request("/_next/static/chunks/a.js", { destination: "script" });
    up = false;
    const res = await sw.request("/_next/static/chunks/a.js", { destination: "script" });
    assert.equal(await res!.text(), "ok");
  });
});

describe("a trip opened inside the app is kept (BUG-006)", () => {
  it("wg-offline-trip fetches the trip page and its static files, and answers", async () => {
    const sw = load(site());
    const reply = await sw.message({ type: "wg-offline-trip", pages: ["/i/12345678/app"] });
    assert.deepEqual(reply, { ok: true, kept: 1 });
    const cache = sw.caches.stores.get("wg-cache-v10")!;
    assert.ok(cache.paths().includes("/i/12345678/app"));
    assert.ok(cache.paths().includes("/_next/static/chunks/trip.js"));
    sw.setOffline(true);
    const res = await sw.request("/i/12345678/app", { navigate: true });
    assert.match(await res!.text(), /Your trip/);
  });

  it("a traveler link with ?screen= reloads from the path-only copy", async () => {
    const sw = load(site());
    await sw.message({ type: "wg-offline-trip", pages: ["/t/tok_123/app?screen=messages"] });
    sw.setOffline(true);
    const res = await sw.request("/t/tok_123/app?screen=messages", { navigate: true });
    assert.match(await res!.text(), /Your trip/);
  });

  it("only trip pages on this origin, and only a real 200, are accepted", async () => {
    const sw = load(site({ "/i/GONE/app": () => basic("not found", 404) }));
    const reply = await sw.message({ type: "wg-offline-trip", pages: ["/account", "https://evil.example/i/x/app", "/i/GONE/app", "/api/companion/chat"] });
    assert.deepEqual(reply, { ok: true, kept: 0 });
    assert.deepEqual(sw.fetched.filter((p) => !p.startsWith("/_next")), ["/i/GONE/app"]);
  });
});

describe("cache safety", () => {
  it("personal signed-in pages other than the trip app are not kept; trip and public pages are", async () => {
    const sw = load(site());
    for (const p of ["/account", "/payments", "/command-center", "/i/X1/app", "/app", "/destinations/paris"]) await sw.request(p, { navigate: true });
    const paths = sw.caches.stores.get("wg-cache-v10")!.paths();
    assert.ok(!paths.includes("/account") && !paths.includes("/payments") && !paths.includes("/command-center"));
    assert.ok(paths.includes("/i/X1/app") && paths.includes("/app") && paths.includes("/destinations/paris"));
  });

  it("/api responses are never handled or cached (except the kept-documents fallback)", async () => {
    const sw = load(site());
    const res = await sw.request("/api/companion/chat?share=x");
    assert.equal(res, undefined, "the worker does not answer /api requests");
    for (const c of sw.caches.stores.values()) assert.ok(!c.paths().some((p) => p.startsWith("/api/")));
  });

  it("the attachments route never writes a cache, and a 5xx falls back to a kept copy", async () => {
    const sw = load(site({ "/api/account/attachments": cf1102 }));
    (await sw.caches.open("wg-offline-docs-v1")).entries.set(abs("/api/account/attachments?id=1"), basic("%PDF", 200, "application/pdf"));
    const res = await sw.request("/api/account/attachments?id=1");
    assert.equal(await res!.text(), "%PDF");
    assert.equal(sw.caches.stores.get("wg-cache-v10"), undefined);
  });

  it("wg-offline-keep answers its caller (it used to throw before replying)", async () => {
    const sw = load(site({ "/api/account/attachments": () => basic("%PDF", 200, "application/pdf") }));
    const reply = await sw.message({ type: "wg-offline-keep", urls: ["/api/account/attachments?id=1"], pages: [] });
    assert.deepEqual(reply, { ok: true, kept: 1, asked: 1 });
  });

  it("sign-out still sweeps kept trip pages", async () => {
    const sw = load(site());
    await sw.message({ type: "wg-offline-trip", pages: ["/i/12345678/app"] });
    await sw.message({ type: "wg-offline-forget" });
    assert.ok(!sw.caches.stores.get("wg-cache-v10")!.paths().includes("/i/12345678/app"));
  });
});

describe("activate: new cache name, old caches cleaned", () => {
  it("deletes wg-cache-v9 but keeps the documents cache and carries trip pages over", async () => {
    const sw = load(site());
    const v9 = await sw.caches.open("wg-cache-v9");
    v9.entries.set(abs("/i/OLD/app"), basic(TRIP_HTML));
    v9.entries.set(abs("/_next/static/chunks/stale.js"), basic("old", 200, "text/javascript"));
    v9.entries.set(abs("/account"), basic("personal"));
    (await sw.caches.open("wg-offline-docs-v1")).entries.set(abs("/api/account/attachments?id=1"), basic("%PDF"));
    await sw.lifecycle("install");
    await sw.lifecycle("activate");
    assert.deepEqual((await sw.caches.keys()).sort(), ["wg-cache-v10", "wg-offline-docs-v1"]);
    const paths = sw.caches.stores.get("wg-cache-v10")!.paths();
    assert.ok(paths.includes("/i/OLD/app"), "the traveler's trip survives the release");
    assert.ok(!paths.includes("/_next/static/chunks/stale.js") && !paths.includes("/account"));
  });
});
