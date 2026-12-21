import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { walletMutationAllowed } from "@/lib/wallet-cross-site";

// Wallet uploads and deletes refuse cross-site requests; same-origin, same-site and header-less requests pass.

function req(headers: Record<string, string>, host = "whitegloveitineraries.com") {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { headers: { get: (name: string) => lower[name.toLowerCase()] ?? null }, nextUrl: { host } };
}

describe("account wallet writes refuse cross-site requests", () => {
  it("refuses a foreign Origin", () => {
    assert.equal(walletMutationAllowed(req({ origin: "https://evil.example" })), false);
    assert.equal(walletMutationAllowed(req({ origin: "https://whitegloveitineraries.com.evil.example" })), false);
    assert.equal(walletMutationAllowed(req({ origin: "null" })), false);
  });
  it("refuses Sec-Fetch-Site cross-site, even with no Origin", () => {
    assert.equal(walletMutationAllowed(req({ "sec-fetch-site": "cross-site" })), false);
    assert.equal(walletMutationAllowed(req({ "sec-fetch-site": "cross-site", origin: "https://whitegloveitineraries.com" })), false);
  });
  it("allows same-origin on production, www, this worker's preview and localhost", () => {
    for (const host of ["whitegloveitineraries.com", "www.whitegloveitineraries.com", "web-quick-add-server-whiteglove.whitegloveitineraries.workers.dev", "localhost:3000"]) {
      const scheme = host.startsWith("localhost") ? "http" : "https";
      assert.equal(walletMutationAllowed(req({ origin: `${scheme}://${host}`, "sec-fetch-site": "same-origin", host }, host)), true, host);
    }
  });
  it("allows same-site and requests with neither header (native app bearer calls)", () => {
    assert.equal(walletMutationAllowed(req({ "sec-fetch-site": "same-site" })), true);
    assert.equal(walletMutationAllowed(req({ "sec-fetch-site": "none" })), true);
    assert.equal(walletMutationAllowed(req({ authorization: "Bearer x" })), true);
  });
  it("refuses another preview's workers.dev origin", () => {
    assert.equal(walletMutationAllowed(req({ origin: "https://other-preview.example.workers.dev" }, "web-quick-add-server-whiteglove.whitegloveitineraries.workers.dev")), false);
  });
  it("POST and DELETE on the wallet route use the check, and owner scoping is unchanged", () => {
    const route = readFileSync("app/api/account/wallet/route.ts", "utf8");
    assert.equal((route.match(/if \(!walletMutationAllowed\(request\)\)/g) ?? []).length, 2);
    assert.equal((route.match(/await signedInEmail\(\)/g) ?? []).length, 2, "POST and DELETE");
    assert.equal((route.match(/await walletSession\(\)/g) ?? []).length, 1, "GET reads the same session cookie");
    assert.match(route, /deleteWalletFile\(email, scope, id\)/);
  });
});
