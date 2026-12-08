import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { ADMIN_TOTAL_CARDS } from "@/lib/admin-overview";
import { sectionCatalog } from "@/lib/admin-nav";

/**
 * The dashboard total tiles must be pressable links to real admin screens.
 *
 * They used to be inert counts. The owner asked for every card to open the
 * matching editor — destinations, guides, batei hachaim, kevarim, countries —
 * rather than looking like furniture on the overview.
 */

// The archive totals moved to the Kosher Travel dashboard (owner, 18 November
// 2026); the tile itself lives with the shared dashboard parts.
const ARCHIVE = readFileSync("app/admin/kosher-travel/page.tsx", "utf8");
const PARTS = readFileSync("components/admin/DashboardParts.tsx", "utf8");
const COUNTRIES_PAGE = readFileSync("app/admin/countries/page.tsx", "utf8");

// Every tile now opens an admin editor: the flat-file sets that used to send
// the owner to their public page — eruvin, shuls and the heritage-cemetery
// locator — each have an editor now (/admin/eruvin, /admin/shuls,
// /admin/heritage-cemeteries).
const PUBLIC_DIRECTORY_HREFS = new Set<string>([]);

describe("dashboard total cards are pressable", () => {
  it("maps every tile to an href and a label", () => {
    assert.equal(ADMIN_TOTAL_CARDS.length, 12);
    for (const card of ADMIN_TOTAL_CARDS) {
      assert.ok(
        card.href.startsWith("/admin/") || PUBLIC_DIRECTORY_HREFS.has(card.href),
        `${card.label} has no admin editor and no known public home`,
      );
      assert.ok(card.label.trim(), `${card.key} is missing its label`);
    }
  });

  it("sends each tile to the screen the owner named", () => {
    const byLabel = Object.fromEntries(ADMIN_TOTAL_CARDS.map((card) => [card.label, card.href]));
    assert.equal(byLabel["Destinations"], "/admin/destinations");
    assert.equal(byLabel["Full guides"], "/admin/destinations");
    assert.equal(byLabel["Things to do"], "/admin/directory/attractions");
    assert.equal(byLabel["Kosher food"], "/admin/directory/food");
    assert.equal(byLabel["Shuls"], "/admin/shuls");
    assert.equal(byLabel["Mikvaos"], "/admin/mikvaos");
    assert.equal(byLabel["Eruvin"], "/admin/eruvin");
    assert.equal(byLabel["Batei hachaim"], "/admin/kevarim");
    assert.equal(byLabel["Kevarim listed"], "/admin/kevarim");
    assert.equal(byLabel["Heritage cemeteries"], "/admin/heritage-cemeteries");
    assert.equal(byLabel["Countries"], "/admin/countries");
    assert.equal(byLabel["Nothing yet"], "/admin/destinations");
  });

  it("lists those editors on the archive page instead of a count wall", () => {
    assert.match(ARCHIVE, /catalog/);
    assert.match(PARTS, /function TotalCard/);
    const known = new Set(sectionCatalog("/admin/kosher-travel").map((item) => item.href));
    for (const card of ADMIN_TOTAL_CARDS) {
      if (PUBLIC_DIRECTORY_HREFS.has(card.href)) continue;
      assert.ok(known.has(card.href), `${card.href} is missing from the archive`);
    }
  });
});

describe("countries has an honest stub, not fake data", () => {
  it("says countries are not set up yet", () => {
    assert.match(COUNTRIES_PAGE, /Not set up yet/);
    assert.match(COUNTRIES_PAGE, /no countries editor yet/i);
  });

  it("does not invent a list of countries to manage", () => {
    assert.doesNotMatch(COUNTRIES_PAGE, /countries\.map|for \(const country/);
    assert.match(COUNTRIES_PAGE, /\/admin\/destinations/);
    assert.match(COUNTRIES_PAGE, /\/admin\/kevarim/);
  });
});
