import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  CACHE_STATUS_HEADER,
  handleSignedOutPageCache,
  type EdgeCache,
} from "@/lib/signed-out-page-cache";
import { sharedDisplayName, viewerIsOwner } from "@/lib/public-share-identity";

const WWW = "https://www.whitegloveitineraries.com";
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const ENCODED_EMAIL = /[A-Za-z0-9._%+-]+%40[A-Za-z0-9.-]+\.[A-Za-z]{2,}/i;

function makeMemoryCache(): EdgeCache & { map: Map<string, Response> } {
  const map = new Map<string, Response>();
  return {
    map,
    async match(key: Request | string) {
      const k = typeof key === "string" ? key : key.url;
      const found = map.get(k);
      return found ? found.clone() : undefined;
    },
    async put(key: Request | string, response: Response) {
      const k = typeof key === "string" ? key : key.url;
      map.set(k, response.clone());
    },
  };
}

/** Script data shaped like the share page's Flight payload for a signed-out visitor. */
function signedOutShareHtml(ownerName: string | undefined, ownerEmail: string) {
  const viewer: string | null = null;
  const props = { shareId: "abcdefghij", viewerIsOwner: viewerIsOwner(viewer, ownerEmail), now: "2026-12-21T00:00:00.000Z" };
  const flight = JSON.stringify(["$", "$L3e", null, props]).replace(/"/g, '\\"');
  return (
    '<html lang="en"><body><p>Shared by ' + sharedDisplayName(ownerName) + "</p>" +
    '<script>self.__next_f.push([1,"' + flight + '"])</script></body></html>'
  );
}

describe("cached signed-out HTML carries no email", () => {
  for (const [label, ownerName] of [["owner with a name", "QA Organizer"], ["owner without a name", undefined], ["owner whose name is an email", "owner@example.com"]] as const) {
    it("share and print miss and hit bodies, and the stored copies, have no email pattern: " + label, async () => {
      for (const path of ["/i/abcdefghij", "/i/abcdefghij/print"]) {
        const cache = makeMemoryCache();
        const ctx = { waitUntil() {} };
        const deps = {
          cache,
          readShareState: async () => ({ version: "v1|v1|", ownerEmail: "owner@example.com" }),
          acquireLock: async () => true,
          releaseLock: async () => {},
          recordOpen: async () => {},
        };
        const render = async () =>
          new Response(signedOutShareHtml(ownerName, "owner@example.com"), { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
        const miss = await handleSignedOutPageCache(new Request(WWW + path), ctx, render, deps);
        assert.equal(miss?.headers.get(CACHE_STATUS_HEADER), "miss", path);
        const missBody = await miss!.text();
        const hit = await handleSignedOutPageCache(new Request(WWW + path), ctx, render, deps);
        assert.equal(hit?.headers.get(CACHE_STATUS_HEADER), "hit", path);
        const hitBody = await hit!.text();
        assert.equal(cache.map.size, 1, path);
        const stored = await [...cache.map.values()][0].clone().text();
        for (const [what, body] of [["miss", missBody], ["hit", hitBody], ["stored", stored]] as const) {
          assert.doesNotMatch(body, EMAIL, path + " " + what);
          assert.doesNotMatch(body, ENCODED_EMAIL, path + " " + what);
          assert.doesNotMatch(body, /owner@example\.com/i, path + " " + what);
        }
      }
    });
  }

  it("the scan catches the old leak shape", () => {
    const leaked = '<script>self.__next_f.push([1,"[\\\"$\\\",\\\"$L3e\\\",null,{\\\"owner\\\":\\\"owner@example.com\\\"}]"])</script>';
    assert.match(leaked, EMAIL);
  });

  it("the cache stores the rendered body unchanged, so a clean render stays clean in the cache", () => {
    const src = readFileSync("lib/signed-out-page-cache.ts", "utf8");
    assert.match(src, /return new Response\(rendered\.body, \{ status: 200, headers \}\);/);
  });
});

describe("P586-03: the cold copy is stored before the render finishes and before the lock is released", () => {
  it("a waiter in another isolate finds the copy as soon as the first render returns", async () => {
    const cache = makeMemoryCache();
    const ctx = { waitUntil() {} };
    const order: string[] = [];
    const originalPut = cache.put.bind(cache);
    cache.put = async (k, v) => {
      await new Promise((r) => setTimeout(r, 20));
      await originalPut(k, v);
      order.push("stored");
    };
    let locked = false;
    const acquireLock = async () => {
      if (locked) return false;
      locked = true;
      return true;
    };
    const releaseLock = async () => {
      order.push("released");
      locked = false;
    };
    let renders = 0;
    const render = async () => {
      renders += 1;
      await new Promise((r) => setTimeout(r, 30));
      return new Response("<html>cold</html>", { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
    };
    const deps = { cache, acquireLock, releaseLock, sleep: async () => { await new Promise((r) => setTimeout(r, 5)); } };
    const first = handleSignedOutPageCache(new Request(WWW + "/itinerary?lang=es"), ctx, render, deps);
    await new Promise((r) => setTimeout(r, 5));
    // Simulate a second isolate: it cannot see the first isolate's in-flight map,
    // so clear it the way a different isolate would not share it.
    const { clearInflightSignedOutCache } = await import("@/lib/signed-out-page-cache");
    const firstDone = first.then((r) => {
      order.push("first-returned");
      return r;
    });
    const r1 = await firstDone;
    assert.equal(r1?.headers.get(CACHE_STATUS_HEADER), "miss");
    assert.deepEqual(order.slice(0, 3), ["stored", "released", "first-returned"]);
    clearInflightSignedOutCache();
    const r2 = await handleSignedOutPageCache(new Request(WWW + "/itinerary?lang=es"), ctx, render, deps);
    assert.equal(r2?.headers.get(CACHE_STATUS_HEADER), "hit");
    assert.equal(renders, 1);
  });
});
