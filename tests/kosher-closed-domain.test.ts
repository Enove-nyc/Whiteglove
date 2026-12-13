import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { CLOSURE_HTML, isClosedKosherHost, isRetiredKosherSubdomain } from "@/lib/kosher-closure";

const headers = (h: Record<string, string>) => ({ get: (k: string) => h[k.toLowerCase()] ?? null });

/**
 * whiteglovekoshertravel.com and www are closed (owner, 18 November 2026;
 * re-confirmed by Avraham, 7 December 2026). On 1 December 2026 commit 5a8312b7
 * removed the middleware closure and the full kosher site came back. These
 * checks fail if that happens again: the middleware must answer the kosher
 * hostnames with the closing notice before any other kosher-host branch, and
 * the main Worker's deploy config must not route those hostnames to itself.
 */
describe("the closed kosher domain stays closed", () => {
  const mw = readFileSync("middleware.ts", "utf8");

  it("treats the apex and www as closed, and retired subdomains as gone", () => {
    assert.equal(isClosedKosherHost(headers({ host: "whiteglovekoshertravel.com" })), true);
    assert.equal(isClosedKosherHost(headers({ host: "www.whiteglovekoshertravel.com" })), true);
    assert.equal(isRetiredKosherSubdomain(headers({ host: "admin.whiteglovekoshertravel.com" })), true);
    assert.equal(isRetiredKosherSubdomain(headers({ host: "www.whiteglovekoshertravel.com" })), false);
    // Never the itineraries site.
    assert.equal(isClosedKosherHost(headers({ host: "www.whitegloveitineraries.com" })), false);
    assert.equal(isClosedKosherHost(headers({ host: "admin.whitegloveitineraries.com" })), false);
    assert.equal(isClosedKosherHost(headers({ host: "book.whitegloveitineraries.com" })), false);
  });

  it("the notice is the one closing page, noindex", () => {
    assert.match(CLOSURE_HTML, /<h1>We have closed\.<\/h1>/);
    assert.match(CLOSURE_HTML, /<meta name="robots" content="noindex">/);
  });

  it("the middleware answers every kosher hostname with the closing notice", () => {
    const start = mw.indexOf("if (isClosedKosherHost(request.headers)) {");
    assert.ok(start > 0, "middleware.ts no longer checks isClosedKosherHost — the kosher domain would serve the site again");
    const block = mw.slice(start, mw.indexOf("\n  }\n", start));
    assert.match(block, /isRetiredKosherSubdomain\(request\.headers\)/, "retired subdomains must still be 404");
    assert.match(block, /status: 404/);
    assert.match(block, /new NextResponse\(CLOSURE_HTML, \{/);
    assert.match(block, /"x-robots-tag": "noindex"/);
  });

  it("the closure runs before every other kosher-host branch and before the itineraries bare-domain redirect", () => {
    const closure = mw.indexOf("if (isClosedKosherHost(request.headers)) {");
    assert.ok(closure > 0);
    for (const later of [
      "const kosherHost = BRAND_HOSTS.kosher.includes(",
      "if (isBareItinerariesHost(request.headers))",
    ]) {
      const at = mw.indexOf(later);
      assert.ok(at > closure, `${later} must come after the kosher closure`);
    }
    // Nothing earlier in middleware() may answer a kosher hostname with the site.
    const before = mw.slice(mw.indexOf("export async function middleware("), closure);
    assert.doesNotMatch(before, /whiteglovekoshertravel\.com"\)\s*\{?\s*return NextResponse\.(next|rewrite)/);
  });

  it("wrangler.jsonc does not route the kosher hostnames to the main Worker", () => {
    const raw = readFileSync("wrangler.jsonc", "utf8");
    const config = JSON.parse(raw.replace(/^\s*\/\/.*$/gm, ""));
    assert.equal(config.name, "whiteglove");
    const routes = ([] as unknown[]).concat(config.routes ?? [], config.route ?? []);
    for (const r of routes) {
      const pattern = typeof r === "string" ? r : String((r as { pattern?: string }).pattern ?? "");
      assert.doesNotMatch(pattern, /whiteglovekoshertravel\.com/, `wrangler route ${pattern} would claim the closed kosher domain`);
    }
    assert.doesNotMatch(raw, /whiteglovekoshertravel\.com/, "wrangler.jsonc must not mention the closed kosher domain");
  });

  it("the front Worker in cloudflare/kosher-closed serves the same notice and never passes a request on", () => {
    const src = readFileSync("cloudflare/kosher-closed/worker.js", "utf8");
    const literal = src.match(/const CLOSURE_HTML = (".*");\n/);
    assert.ok(literal, "cloudflare/kosher-closed/worker.js must define CLOSURE_HTML");
    assert.equal(JSON.parse(literal![1]), CLOSURE_HTML, "the front Worker's page drifted from lib/kosher-closure.ts");
    // Comments stripped, so the note "never calls fetch()" does not trip this.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const calls = code.replace(/async fetch\(request\)/, "");
    assert.doesNotMatch(calls, /\bfetch\s*\(/, "the front Worker must not forward requests to the main site");
  });
});
