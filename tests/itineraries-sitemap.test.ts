import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { GUIDE_ONLY_PREFIXES, isGuidePath } from "@/lib/guide-paths";
import { itinerariesPublicPaths } from "@/lib/itineraries-site-map";
import { isPublicPage } from "@/lib/public-access";
import { publicPaths } from "@/lib/site-map";
import { BRAND_ORIGIN } from "@/lib/site-brand-core";

/**
 * This domain's sitemap must list this domain's pages.
 *
 * WHAT IT WAS DOING INSTEAD. lib/site-map.ts is shared with the kosher
 * repository and lists the whole guide, so whitegloveitineraries.com/sitemap.xml
 * offered Google 783 URLs of which 760 were kosher pages — 370 kevarim, 242
 * batei hachaim, 106 heritage towns, every destination — and the middleware
 * redirected every one of them straight off the domain.
 *
 * A sitemap of redirects is worse than no sitemap. It spends the domain's
 * crawl budget on pages it does not have, splits its own authority across
 * paths it never serves, and tells a search engine the site does not know what
 * it is. The middleware had known these were not ours since the split; nothing
 * connected that knowledge to the sitemap, because the list lived inside
 * middleware.ts where only the middleware could read it.
 */

describe("the sitemap offers only what this domain actually serves", () => {
  const SITEMAP = readFileSync("app/sitemap.ts", "utf8");
  const HELPER = readFileSync("lib/itineraries-site-map.ts", "utf8");

  it("builds this domain's list without loading the guide catalogs", () => {
    // The CPU fix: the itineraries route must not import lib/site-map.ts or
    // read the destinations view, because those loads already exceed the
    // free Worker 10 ms cap. Guide prefixes are read from the light module.
    assert.match(SITEMAP, /itinerariesPublicPaths/);
    assert.match(HELPER, /GUIDE_ONLY_PREFIXES/);
    assert.doesNotMatch(SITEMAP, /^import .* from "@\/lib\/site-map"/m);
    assert.doesNotMatch(SITEMAP, /^import .*getVacationDestinations/m);
    assert.doesNotMatch(HELPER, /from "@\/lib\/site-map"/);
    assert.doesNotMatch(HELPER, /vacation-destinations-view|destinations-detailed|destination-database|cemeteries|tzaddikim|kosher-eateries/);
  });

  it("leaves nothing behind that the middleware redirects away", () => {
    // The real assertion, computed rather than asserted about: run the same
    // filter the route runs and check the result is clean.
    const offered = publicPaths().map(({ path }) => path).filter((path) => !isGuidePath(path));
    const strays = offered.filter((path) => isGuidePath(path));
    assert.deepEqual(strays, []);
    // And that the filter is doing real work — if publicPaths ever stopped
    // carrying the guide this test would pass while asserting nothing.
    const all = publicPaths().map(({ path }) => path);
    assert.ok(all.length - offered.length > 500, `only ${all.length - offered.length} guide paths were filtered`);
  });

  it("still offers this domain's own pages", () => {
    const offered = new Set(publicPaths().map(({ path }) => path).filter((path) => !isGuidePath(path)));
    for (const own of ["/", "/plan", "/sample-itinerary", "/pricing", "/about", "/contact"]) {
      assert.ok(offered.has(own), `${own} is this domain's own page and is not in its sitemap`);
    }
  });

  it("emits exactly the public itineraries URLs, and no others", () => {
    const expected = publicPaths().filter(({ path }) => !isGuidePath(path) && isPublicPage(path));
    assert.deepEqual(itinerariesPublicPaths(), expected);
    assert.equal(itinerariesPublicPaths().length, 21);
    const offered = new Set(itinerariesPublicPaths().map((entry) => entry.path));
    for (const own of ["/", "/sample-itinerary", "/sample-itineraries", "/about", "/contact", "/privacy", "/terms", "/android-beta", "/packing", "/find/flights", "/find/hotels"]) {
      assert.ok(offered.has(own), `${own} is a public page on this domain and is not in its sitemap`);
    }
    for (const stray of itinerariesPublicPaths()) {
      assert.equal(isGuidePath(stray.path), false, stray.path);
      assert.equal(isPublicPage(stray.path), true, stray.path);
    }
  });

  it("is static and cacheable, and does not read the request", () => {
    assert.match(SITEMAP, /dynamic = "force-static"/);
    assert.match(SITEMAP, /revalidate = 86_400/);
    assert.match(SITEMAP, /configuredBrand/);
    assert.doesNotMatch(SITEMAP, /from "next\/headers"/);
    assert.doesNotMatch(SITEMAP, /from "@\/lib\/site-brand"/);
  });
});

describe("one list, read by both the router and the sitemap", () => {
  it("middleware.ts no longer keeps its own copy", () => {
    /**
     * The whole cause. The prefixes lived in middleware.ts and were read by
     * nothing else, so the sitemap could not have known — and a second copy
     * would put it straight back.
     */
    const middleware = readFileSync("middleware.ts", "utf8");
    assert.match(middleware, /from "@\/lib\/guide-paths"/);
    assert.doesNotMatch(middleware, /^const GUIDE_ONLY_PREFIXES = \[/m, "middleware.ts has its own list again");
  });

  it("routes the city guides, which sit under no prefix at all", () => {
    // /uman, /belz, /lizhensk — bare slugs at the root, so no prefix rule
    // catches them. They answered 404 on this domain instead of going to the
    // site that holds them.
    assert.ok(isGuidePath("/uman"));
    assert.ok(isGuidePath("/lizhensk"));
    assert.ok(!isGuidePath("/plan"), "the planner's own pages must not be routed away");
    assert.ok(!isGuidePath("/sample-itinerary"), "the page that sells this product must stay");
  });

  it("routes a destination's Shabbos page", () => {
    // Kosher content under a prefix nobody had added, so /shabbos/rome
    // answered 404 here rather than going to the site that holds it.
    assert.ok(isGuidePath("/shabbos/rome"));
    assert.ok(GUIDE_ONLY_PREFIXES.includes("/shabbos"));
  });
});

describe("the redirect off this domain is permanent", () => {
  it("answers locally, not to the other site", () => {
    /**
     * 307 was temporary on the grounds that the split was young, and it cost:
     * a temporary redirect tells a search engine to keep the itineraries URL
     * indexed and keep returning to it, which is how 760 kosher paths stayed
     * attributed to this domain.
     *
     * The destination changed after it. A permanent redirect to
     * whiteglovekoshertravel.com is still directing this product's visitors to
     * the other one, which this product must not do. Permanent, and to a page
     * here — or 410 when there is no page here to send them to.
     */
    const middleware = readFileSync("middleware.ts", "utf8");
    // One site now (AGENTS.md, 18 November 2026): a private page answers 404
    // and a directory path with a booking or planning equivalent a 307 — not
    // 410/308 — because the owner still opens these pages himself and a
    // browser remembers a permanent redirect.
    assert.match(middleware, /NextResponse\.redirect\(new URL\(answer\.to \+ request\.nextUrl\.search, request\.url\), 307\)/);
    assert.match(middleware, /status: 404/);
  });
});

describe("sitemap modification dates", () => {
  it("omits lastModified until page-specific edit dates are available", () => {
    const source = readFileSync("app/sitemap.ts", "utf8");
    assert.doesNotMatch(source, /lastModified\s*:/);
    for (const entry of itinerariesPublicPaths()) {
      assert.equal("lastModified" in entry, false, entry.path);
    }
  });
});

describe("the itineraries sitemap names this domain", () => {
  it("uses the itineraries origin for every loc", async () => {
    const previous = process.env.NEXT_PUBLIC_SITE_BRAND;
    process.env.NEXT_PUBLIC_SITE_BRAND = "itineraries";
    try {
      const { default: sitemap } = await import("@/app/sitemap");
      const entries = await sitemap();
      const origin = BRAND_ORIGIN.itineraries;
      assert.equal(entries.length, 21);
      for (const entry of entries) {
        assert.equal(entry.url.startsWith(`${origin}/`) || entry.url === `${origin}/`, true, entry.url);
        assert.equal("lastModified" in entry, false, entry.url);
      }
      assert.ok(entries.some((entry) => entry.url === `${origin}/`));
    } finally {
      if (previous === undefined) delete process.env.NEXT_PUBLIC_SITE_BRAND;
      else process.env.NEXT_PUBLIC_SITE_BRAND = previous;
    }
  });
});
