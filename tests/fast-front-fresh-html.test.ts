import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";
import { FRESH_HTML_HEADER, FRESH_HTML_TTL_S, forgetFreshHtmlMode, freshHtmlTarget, serveFreshHtml, shareExpiryKey, type FreshHtmlDeps } from "../lib/fresh-html";
import { PRIVATE_DATA_PATH, readNextHtmlCache, storeNextHtmlCache } from "../lib/next-html-cache";

const ORIGIN = "https://www.whitegloveitineraries.com";
const SHARE = "crJefXAdchrkk0dT11wO";
const OWNER = "qa-owner@example.com";

function fakeStore(options: { scripts?: boolean; fail?: boolean } = {}) {
  const data = new Map<string, string>();
  let calls = 0;
  const pipeline = async (commands: (string | number)[][]) => {
    calls++;
    if (options.fail) return undefined;
    return commands.map((command) => {
      const [name, ...args] = command.map(String);
      if (name === "GET") return data.get(args[0]) ?? null;
      if (name === "SET") { data.set(args[0], args[1]); return "OK"; }
      if (name === "EVAL") {
        if (options.scripts === false) return undefined;
        const count = Number(args[1]);
        return args.slice(2, 2 + count).map((key) => {
          const value = data.get(key);
          return value === undefined ? "-" : createHash("sha1").update(value).digest("hex");
        });
      }
      return undefined;
    });
  };
  return { data, pipeline, calls: () => calls };
}

function visit(path: string, headers: Record<string, string> = {}, method = "GET") {
  return new Request(ORIGIN + path, { method, headers: { accept: "text/html", ...headers } });
}

function page(body: string, extra: Record<string, string> = {}) {
  return new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate", ...extra } });
}

const waits: Promise<unknown>[] = [];
const ctx = { waitUntil(p: Promise<unknown>) { waits.push(p); } };
async function settle() { await Promise.all(waits.splice(0)); }

function setup(options: { scripts?: boolean; fail?: boolean } = {}) {
  const store = fakeStore(options);
  let now = Date.UTC(2026, 11, 27, 4, 0, 0);
  const opens: string[] = [];
  const deps: FreshHtmlDeps = {
    pipeline: store.pipeline,
    now: () => now,
    lockCovers: async () => false,
    shareAvailable: async () => true,
    recordOpen: async (shareId) => { opens.push(shareId); },
  };
  return { store, deps, opens, advance: (ms: number) => { now += ms; } };
}

function renderer(bodies: string[] | (() => Response)) {
  let count = 0;
  const fn = async () => {
    count++;
    if (typeof bodies === "function") return bodies();
    return page(bodies[Math.min(count - 1, bodies.length - 1)]);
  };
  return { fn, count: () => count };
}

beforeEach(() => forgetFreshHtmlMode());

describe("fresh signed-out HTML: public pages", () => {
  it("renders /itinerary once with the deployed settings and serves the same bytes after", async () => {
    const { store, deps } = setup();
    store.data.set("white-glove:travel-essentials", JSON.stringify({ sectionEnabled: true }));
    const render = renderer(["<html>Travel essentials for this trip</html>"]);
    const first = await serveFreshHtml(visit("/itinerary"), ctx, render.fn, "v1", deps);
    assert.equal(first?.headers.get(FRESH_HTML_HEADER), "miss");
    assert.equal(await first?.text(), "<html>Travel essentials for this trip</html>");
    await settle();
    for (const path of ["/itinerary"]) {
      const hit = await serveFreshHtml(visit(path), ctx, render.fn, "v1", deps);
      assert.equal(hit?.headers.get(FRESH_HTML_HEADER), "hit");
      assert.equal(await hit?.text(), "<html>Travel essentials for this trip</html>");
      assert.match(hit?.headers.get("cache-control") ?? "", /private/);
    }
    assert.equal(render.count(), 1);
  });

  it("keeps each language and the default apart", async () => {
    const { deps } = setup();
    for (const [path, body] of [["/itinerary", "en"], ["/itinerary?lang=es", "es"], ["/itinerary?lang=he", "he"]]) {
      const r = renderer([body]);
      assert.equal(await (await serveFreshHtml(visit(path), ctx, r.fn, "v1", deps))?.text(), body);
      await settle();
    }
    const none = renderer(["never"]);
    assert.equal(await (await serveFreshHtml(visit("/itinerary?lang=he"), ctx, none.fn, "v1", deps))?.text(), "he");
    assert.equal(await (await serveFreshHtml(visit("/itinerary"), ctx, none.fn, "v1", deps))?.text(), "en");
    assert.equal(none.count(), 0);
  });

  it("renders again when a setting the page shows changes", async () => {
    const { store, deps } = setup();
    store.data.set("white-glove:travel-essentials", JSON.stringify({ sectionEnabled: true }));
    const render = renderer(["<html>with essentials</html>", "<html>section off</html>"]);
    await serveFreshHtml(visit("/itinerary"), ctx, render.fn, "v1", deps);
    await settle();
    store.data.set("white-glove:travel-essentials", JSON.stringify({ sectionEnabled: false }));
    const after = await serveFreshHtml(visit("/itinerary"), ctx, render.fn, "v1", deps);
    assert.equal(await after?.text(), "<html>section off</html>");
    assert.equal(render.count(), 2);
  });

  it("renders again for a new deploy, a new day and past the TTL", async () => {
    const { deps, advance } = setup();
    const render = renderer(["a", "b", "c", "d"]);
    await serveFreshHtml(visit("/follow-flight"), ctx, render.fn, "v1", deps); await settle();
    await serveFreshHtml(visit("/follow-flight"), ctx, render.fn, "v2", deps); await settle();
    assert.equal(render.count(), 2);
    advance(FRESH_HTML_TTL_S * 1000 + 1);
    await serveFreshHtml(visit("/follow-flight"), ctx, render.fn, "v2", deps); await settle();
    assert.equal(render.count(), 3);
    advance(24 * 3600 * 1000);
    await serveFreshHtml(visit("/follow-flight"), ctx, render.fn, "v2", deps);
    assert.equal(render.count(), 4);
  });

  it("works with plain reads when the store refuses scripts", async () => {
    const { store, deps } = setup({ scripts: false });
    store.data.set("white-glove:content", "{}");
    const render = renderer(["one", "two"]);
    await serveFreshHtml(visit("/show-card"), ctx, render.fn, "v1", deps); await settle();
    assert.equal((await serveFreshHtml(visit("/show-card"), ctx, render.fn, "v1", deps))?.headers.get(FRESH_HTML_HEADER), "hit");
    store.data.set("white-glove:content", JSON.stringify({ changed: true }));
    assert.equal(await (await serveFreshHtml(visit("/show-card"), ctx, render.fn, "v1", deps))?.text(), "two");
  });

  it("never handles signed-in, private, router, locked or unusual requests", async () => {
    const { deps } = setup();
    const render = renderer(["x"]);
    const skipped = [
      visit("/itinerary", { cookie: "white_glove_account=abc" }),
      visit("/itinerary", { cookie: "theme=dark; white_glove_site_access=1" }),
      visit("/itinerary", { cookie: "__Host-wg-booking=t" }),
      visit("/itinerary", { authorization: "Bearer token" }),
      visit("/itinerary", { rsc: "1" }),
      visit("/itinerary?lang=fr"),
      visit("/itinerary?lang=es&x=1"),
      visit("/itinerary?utm=1"),
      visit("/book?lang=es"),
      visit("/about"),
      visit("/itinerary", {}, "POST"),
    ];
    for (const request of skipped) assert.equal(await serveFreshHtml(request, ctx, render.fn, "v1", deps), null, request.url + " " + request.method);
    assert.equal(await serveFreshHtml(visit("/book"), ctx, render.fn, "v1", { ...deps, lockCovers: async () => true }), null);
    assert.equal(await serveFreshHtml(new Request("https://whiteglovekoshertravel.com/itinerary", { headers: { accept: "text/html" } }), ctx, render.fn, "v1", deps), null);
    assert.equal(render.count(), 0);
  });

  it("does not store a cookie-setting or non-200 answer, and fails closed on a store error", async () => {
    const { store, deps } = setup();
    const cookie = renderer(() => page("cookie", { "set-cookie": "lang=es; Path=/" }));
    const first = await serveFreshHtml(visit("/itinerary"), ctx, cookie.fn, "v1", deps);
    assert.equal(first?.headers.get(FRESH_HTML_HEADER), "bypass");
    await settle();
    assert.equal([...store.data.keys()].some((k) => k.startsWith("white-glove:fresh-html:")), false);
    const redirect = renderer(() => new Response(null, { status: 307, headers: { location: "/access" } }));
    assert.equal((await serveFreshHtml(visit("/book"), ctx, redirect.fn, "v1", deps))?.status, 307);
    await settle();
    assert.equal([...store.data.keys()].some((k) => k.startsWith("white-glove:fresh-html:")), false);
    const broken = setup({ fail: true });
    const brokenAnswer = await serveFreshHtml(visit("/itinerary"), ctx, renderer(["x"]).fn, "v1", broken.deps);
    assert.equal(brokenAnswer?.headers.get(FRESH_HTML_HEADER), "bypass");
  });

  it("answers HEAD only from a stored copy", async () => {
    const { deps } = setup();
    const render = renderer(["body"]);
    assert.equal(await serveFreshHtml(visit("/itinerary", {}, "HEAD"), ctx, render.fn, "v1", deps), null);
    await serveFreshHtml(visit("/itinerary"), ctx, render.fn, "v1", deps); await settle();
    const head = await serveFreshHtml(visit("/itinerary", {}, "HEAD"), ctx, render.fn, "v1", deps);
    assert.equal(head?.status, 200);
    assert.equal(await head?.text(), "");
    assert.equal(render.count(), 1);
  });
});

describe("fresh signed-out HTML: shared trips", () => {
  function seedShare(store: ReturnType<typeof fakeStore>, kind = "client") {
    store.data.set("white-glove:itinerary-share:" + SHARE, JSON.stringify({ ownerEmail: OWNER, kind }));
    store.data.set("white-glove:account:" + OWNER, JSON.stringify({ name: "QA" }));
    store.data.set("white-glove:account-data:" + OWNER, JSON.stringify({ trips: [{ id: "qa-trip-1", shareId: SHARE, updatedAt: "1" }] }));
  }

  it("serves a signed-out share from the store and records the open", async () => {
    const { store, deps, opens } = setup();
    seedShare(store);
    const render = renderer(["<html>QA preview: Lake Como</html>"]);
    await serveFreshHtml(visit("/i/" + SHARE), ctx, render.fn, "v1", deps); await settle();
    const hit = await serveFreshHtml(visit("/i/" + SHARE), ctx, render.fn, "v1", deps); await settle();
    assert.equal(hit?.headers.get(FRESH_HTML_HEADER), "hit");
    assert.equal(await hit?.text(), "<html>QA preview: Lake Como</html>");
    assert.equal(render.count(), 1);
    assert.deepEqual(opens, [SHARE]);
  });

  it("renders again when the trip, the owner, the expiry or the share changes", async () => {
    const { store, deps } = setup();
    seedShare(store);
    const render = renderer(["v1", "trip edited", "renamed", "expired", "revoked"]);
    const get = async () => (await serveFreshHtml(visit("/i/" + SHARE), ctx, render.fn, "v1", deps))?.text();
    assert.equal(await get(), "v1"); await settle();
    store.data.set("white-glove:account-data:" + OWNER, JSON.stringify({ trips: [{ id: "qa-trip-1", shareId: SHARE, updatedAt: "2" }] }));
    assert.equal(await get(), "trip edited"); await settle();
    store.data.set("white-glove:account:" + OWNER, JSON.stringify({ name: "QA renamed" }));
    assert.equal(await get(), "renamed"); await settle();
    store.data.set(shareExpiryKey(SHARE), JSON.stringify({ until: "2026-12-01" }));
    assert.equal(await get(), "expired"); await settle();
    store.data.delete("white-glove:itinerary-share:" + SHARE);
    assert.equal(await get(), "revoked"); await settle();
    assert.equal(render.count(), 5);
  });

  it("never caches a private share or a signed-in visitor", async () => {
    const { store, deps } = setup();
    seedShare(store, "self");
    const render = renderer(["private"]);
    assert.equal(await serveFreshHtml(visit("/i/" + SHARE), ctx, render.fn, "v1", deps), null);
    seedShare(store);
    assert.equal(await serveFreshHtml(visit("/i/" + SHARE, { cookie: "white_glove_account=owner" }), ctx, render.fn, "v1", deps), null);
    assert.equal(await serveFreshHtml(visit("/i/" + SHARE, { authorization: "Bearer x" }), ctx, render.fn, "v1", deps), null);
    assert.equal(await serveFreshHtml(visit("/i/" + SHARE + "/print"), ctx, render.fn, "v1", deps), null);
    assert.equal(render.count(), 0);
  });

  it("keeps mobile and desktop copies apart (share promotions differ)", async () => {
    const { store, deps } = setup();
    seedShare(store);
    const mobile = { "user-agent": "Mozilla/5.0 (iPhone) Mobile" };
    await serveFreshHtml(visit("/i/" + SHARE, mobile), ctx, renderer(["mobile"]).fn, "v1", deps); await settle();
    const desktop = await serveFreshHtml(visit("/i/" + SHARE), ctx, renderer(["desktop"]).fn, "v1", deps);
    assert.equal(await desktop?.text(), "desktop");
  });

  it("target parsing", () => {
    assert.equal(freshHtmlTarget(visit("/i/" + SHARE + "?lang=he"))?.kind, "share");
    assert.equal(freshHtmlTarget(visit("/i/short")), null);
  });
});

describe("next html cache skips trip and account pages", () => {
  it("does not store or serve /i/<share> with a query string", async () => {
    assert.ok(PRIVATE_DATA_PATH.test("/i/" + SHARE));
    assert.ok(PRIVATE_DATA_PATH.test("/t/door/app"));
    assert.ok(!PRIVATE_DATA_PATH.test("/join"));
    const request = new Request(ORIGIN + "/i/" + SHARE + "?x=1", { headers: { accept: "text/html" } });
    await storeNextHtmlCache(request, page("<html>trip</html>"), "v1", () => undefined);
    assert.equal(await readNextHtmlCache(request, "v1"), null);
  });
});

describe("fresh html without a configured store, and the deployed entry", () => {
  it("reuses a signed-out page from the Cache API and marks x-wg-fresh-html", async () => {
    const savedUrl = process.env.UPSTASH_REDIS_REST_URL;
    const savedToken = process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    const savedCaches = (globalThis as { caches?: unknown }).caches;
    const stored = new Map<string, Response>();
    (globalThis as { caches?: unknown }).caches = {
      default: {
        async match(key: Request | string) {
          const hit = stored.get(String(key));
          return hit ? hit.clone() : undefined;
        },
        async put(key: Request | string, response: Response) {
          stored.set(String(key), response);
        },
      },
    };
    try {
      let renders = 0;
      const render = async () => {
        renders++;
        return page("<html>itinerary</html>");
      };
      const first = await serveFreshHtml(visit("/itinerary"), ctx, render, "v-nostore");
      assert.equal(first?.headers.get(FRESH_HTML_HEADER), "miss");
      await settle();
      const second = await serveFreshHtml(visit("/itinerary"), ctx, render, "v-nostore");
      assert.equal(second?.headers.get(FRESH_HTML_HEADER), "hit");
      assert.equal(await second?.text(), "<html>itinerary</html>");
      assert.equal(renders, 1);
    } finally {
      if (savedUrl === undefined) delete process.env.UPSTASH_REDIS_REST_URL; else process.env.UPSTASH_REDIS_REST_URL = savedUrl;
      if (savedToken === undefined) delete process.env.UPSTASH_REDIS_REST_TOKEN; else process.env.UPSTASH_REDIS_REST_TOKEN = savedToken;
      (globalThis as { caches?: unknown }).caches = savedCaches;
    }
  });

  it("does not keep a page when a configured store read fails", async () => {
    const store = fakeStore({ fail: true });
    let renders = 0;
    const response = await serveFreshHtml(visit("/itinerary"), ctx, async () => {
      renders++;
      return page("<html>no essentials</html>");
    }, "v1", { pipeline: store.pipeline, lockCovers: async () => false });
    assert.equal(response?.headers.get(FRESH_HTML_HEADER), "bypass");
    assert.equal(renders, 1);
    await settle();
    assert.equal(store.data.size, 0);
  });

  it("the deployed entry reaches fresh HTML before the old signed-out cache", () => {
    const entry = readFileSync("cloudflare-entry.ts", "utf8");
    const worker = readFileSync("cloudflare-worker.ts", "utf8");
    const wrangler = readFileSync("wrangler.jsonc", "utf8");
    assert.match(wrangler, /"main":\s*"cloudflare-entry\.ts"/);
    assert.match(entry, /import\("\.\/cloudflare-worker"\)/);
    const fresh = worker.indexOf("await serveFreshHtml(");
    const old = worker.indexOf("await handleSignedOutPageCache(");
    const front = worker.indexOf("await serveFrontLayer(");
    assert.ok(front >= 0 && fresh > front && old > fresh);
  });
});
