import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { staticVariantFor } from "@/lib/static-variants";
import { signedOutCacheTarget } from "@/lib/signed-out-page-cache";

const WWW = "https://www.whitegloveitineraries.com";

function req(url: string, headers: Record<string, string> = {}) {
  return new Request(url, { headers });
}

describe("signed-out caching rules", () => {
  it("serves /privacy?app=1 from its own prerendered copy only when signed out", () => {
    assert.equal(staticVariantFor(req(WWW + "/privacy?app=1")), "/static-variant/privacy/app");
    assert.equal(staticVariantFor(req(WWW + "/privacy?app=1", { cookie: "white_glove_account=abc" })), null);
    assert.equal(staticVariantFor(req(WWW + "/privacy?app=1", { authorization: "Bearer abc" })), null);
    assert.equal(staticVariantFor(req(WWW + "/privacy")), "/static-variant/privacy");
    assert.equal(staticVariantFor(req(WWW + "/privacy?lang=es")), "/static-variant/privacy/es");
    assert.equal(staticVariantFor(req(WWW + "/privacy?app=0")), null);
  });

  it("does not cache print, share or itinerary when a session cookie or Authorization is present", () => {
    assert.deepEqual(signedOutCacheTarget(req(WWW + "/itinerary")), { kind: "itinerary", shareId: "" });
    assert.deepEqual(signedOutCacheTarget(req(WWW + "/i/abcdefghij/print")), { kind: "print", shareId: "abcdefghij" });
    assert.deepEqual(signedOutCacheTarget(req(WWW + "/i/abcdefghij")), { kind: "share", shareId: "abcdefghij" });
    for (const path of ["/itinerary", "/i/abcdefghij/print", "/i/abcdefghij"]) {
      assert.equal(signedOutCacheTarget(req(WWW + path, { cookie: "white_glove_account=abc" })), null, path + " cookie");
      assert.equal(signedOutCacheTarget(req(WWW + path, { authorization: "Bearer abc" })), null, path + " authorization");
    }
  });

  it("does not treat other query strings or methods as cacheable", () => {
    assert.equal(signedOutCacheTarget(req(WWW + "/i/abcdefghij/print?lang=he")), null);
    assert.equal(signedOutCacheTarget(new Request(WWW + "/itinerary", { method: "POST" })), null);
  });

  it("does not store a response that sets a cookie, and skips a share that is gone or private", () => {
    const src = readFileSync("lib/signed-out-page-cache.ts", "utf8");
    assert.match(src, /!response\.headers\.has\("set-cookie"\)/);
    assert.match(src, /if \(!share\?\.ownerEmail\) return null/);
    assert.match(src, /if \(share\.kind === "self"\) return null/);
    assert.match(src, /trip\?\.updatedAt/);
  });
});
