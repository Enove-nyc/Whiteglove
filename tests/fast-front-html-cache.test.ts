import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readNextHtmlCache, storeNextHtmlCache } from "../lib/next-html-cache";

function page(path: string, cookie?: string, authorization?: string) {
  const headers = new Headers({ accept: "text/html" });
  if (cookie) headers.set("cookie", cookie);
  if (authorization) headers.set("authorization", authorization);
  return new Request("https://www.whitegloveitineraries.com" + path, { headers });
}

function html(body: string, extra?: Record<string, string>) {
  return new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8", ...(extra ?? {}) } });
}

describe("next html cache", () => {
  it("caches signed-out HTML and serves it back", async () => {
    const request = page("/about?cache-test=signed-out");
    await storeNextHtmlCache(request, html("<html>signed out</html>"), "v1", () => undefined);
    const hit = await readNextHtmlCache(request, "v1");
    assert.ok(hit);
    assert.equal(await hit.text(), "<html>signed out</html>");
  });

  it("never caches signed-in HTML", async () => {
    const request = page("/about?cache-test=signed-in", "white_glove_account=session-value");
    await storeNextHtmlCache(request, html("<html>private</html>"), "v1", () => undefined);
    assert.equal(await readNextHtmlCache(request, "v1"), null);
    const bearer = page("/about?cache-test=bearer", undefined, "Bearer token");
    await storeNextHtmlCache(bearer, html("<html>bearer</html>"), "v1", () => undefined);
    assert.equal(await readNextHtmlCache(bearer, "v1"), null);
  });

  it("never stores a response that sets a cookie", async () => {
    const request = page("/about?cache-test=set-cookie");
    await storeNextHtmlCache(request, html("<html>cookie</html>", { "set-cookie": "lang=es; Path=/" }), "v1", () => undefined);
    assert.equal(await readNextHtmlCache(request, "v1"), null);
  });
});
