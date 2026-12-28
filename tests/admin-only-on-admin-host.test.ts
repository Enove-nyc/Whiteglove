import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const MIDDLEWARE = readFileSync("middleware.ts", "utf8");

describe("the admin answers only on its own hostname", () => {
  it("answers /admin and /admin/* on every other host with the ordinary 404, before any redirect", () => {
    const rule = MIDDLEWARE.indexOf('(pathname === "/admin" || pathname.startsWith("/admin/")) && !isAdminHost(request)');
    assert.ok(rule > 0, "the 404 rule exists");
    assert.match(MIDDLEWARE.slice(rule, rule + 120), /return goneResponse\(\)/);
    assert.ok(rule < MIDDLEWARE.indexOf("if (isBareItinerariesHost(request.headers))"), "the apex answers 404 itself, not a redirect to www first");
    assert.match(MIDDLEWARE, /function goneResponse\([^)]*\): NextResponse \{[\s\S]*?status: 404/);
  });

  it("serves the admin app manifest only on the admin host, starting and scoped at its root", () => {
    const manifest = readFileSync("app/admin.webmanifest/route.ts", "utf8");
    assert.match(manifest, /if \(!onAdminHost\) return new Response\("Not found", \{ status: 404/);
    assert.match(manifest, /const base = "\/";/);
    assert.match(manifest, /start_url: base,\s*scope: base,/);
  });

  it("links to the admin nowhere on the public site, its sitemap, robots or llms.txt", () => {
    assert.doesNotMatch(readFileSync("app/account/page.tsx", "utf8"), /OpenAdminButton|href="\/admin/);
    assert.doesNotMatch(readFileSync("public/llms.txt", "utf8"), /\/admin\b/);
    assert.doesNotMatch(readFileSync("lib/site-map-entries.ts", "utf8"), /"\/admin/);
  });
});
