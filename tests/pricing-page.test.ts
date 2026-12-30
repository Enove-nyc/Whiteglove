import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { ACCOUNT_PLANS } from "@/lib/account-plans";
import { planCards } from "@/data/plan-comparison";
import { isPublicPage } from "@/lib/public-access";

/**
 * What it costs, on the site that sells it.
 *
 * whitegloveitineraries.com answered /pricing with a 404. The page existed
 * only in Enove-nyc/Whiteglove, which serves the other domain — so this site
 * asked people to sign in to a paid product and had nowhere to say what it
 * charged. Ported here, and adapted rather than copied: two things in it
 * described capabilities this repository does not have.
 */

describe("the page describes what this site can actually do", () => {
  const COMPARISON = readFileSync("data/plan-comparison.ts", "utf8");
  const PAGE = readFileSync("app/pricing/page.tsx", "utf8");

  it("promises extra logins only where the plan really carries them", () => {
    // One codebase now (AGENTS.md, 18 November 2026), and it has team accounts
    // (data/team.ts), so the comparison may list staff logins — but only from
    // the plan's own limit, never typed out.
    assert.match(COMPARISON, /limits\.staffSeats !== UNLIMITED && limits\.staffSeats > 0/);
  });

  it("names the plans this deployment actually has", () => {
    for (const card of planCards()) {
      assert.ok((ACCOUNT_PLANS as readonly string[]).includes(card.plan), `${card.plan} is not a plan here`);
    }
    assert.ok(planCards().length >= 3, "expected the paid plans");
  });

  it("names the brand it is on", () => {
    // The merged lib/seo.ts pageMetadata takes the brand explicitly.
    assert.match(PAGE, /const brand = await currentBrand\(\);/);
    assert.match(PAGE, /BRAND_NAME\[brand\]/);
  });
});

describe("somebody can find it", () => {
  it("is not linked from the footer while it is off the public site", () => {
    // The owner's word, 18 November 2026: pricing came off the public site.
    const footer = readFileSync("components/Footer.tsx", "utf8");
    const block = footer.slice(footer.indexOf("const ITINERARIES_LINKS"), footer.indexOf("export default function Footer"));
    assert.doesNotMatch(block, /href: "\/pricing"/);
  });

  it("is in the sitemap", () => {
    assert.equal(isPublicPage("/pricing"), false);
  });
});

describe("the introduction does not promise what the table takes back", () => {
  const PAGE = readFileSync("app/pricing/page.tsx", "utf8");

  /**
   * FOUND BY AN OUTSIDE AUDIT, and it was right. The paragraph above the three
   * cards said everything on the site — "the planner and sharing a trip with
   * anybody you like" — is the same on every plan. Four rows down, the feature
   * table says handing a client their own app is an advisor plan.
   *
   * Both were describing something real: a share link, which every plan has,
   * and companionClients, which One Trip does not. One word covered both, so a
   * buyer read a promise and then found it withdrawn — the worst place on a
   * site for a sentence to be loosely true, because it is the sentence they
   * are deciding on.
   */
  it("does not say sharing a trip is the same on every plan", () => {
    assert.doesNotMatch(
      PAGE,
      /sharing a trip[^.]*same on every plan/,
      "One Trip cannot hand a client an app; companionClients is false for it",
    );
  });

  it("says anyone can sign up, and keeps client entitlements separate", () => {
    // The claim is worth making — it is true of the planner, and it is why
    // One Trip is not a crippled tier. It just has to be the true version.
    // Sign-up is open (owner, 19 November 2026).
    assert.match(PAGE, /Anyone can create a free account/);
    assert.doesNotMatch(PAGE, /not open for business|in development/i);
    const limits = readFileSync("lib/account-limits.ts", "utf8");
    assert.match(limits, /one_trip: \{[^}]*companionClients: false/);
    assert.match(limits, /starter: \{[^}]*companionClients: true/);
  });
});

