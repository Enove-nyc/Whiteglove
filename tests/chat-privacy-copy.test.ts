import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const shared = "A public trip link or trip code opens the shared itinerary only. It does not open family chat.";

describe("trip code does not open family chat", () => {
  it("says the same thing on the Terms and Privacy pages in English", () => {
    const terms = readFileSync("components/page-views/TermsView.tsx", "utf8");
    const privacy = readFileSync("components/AppPrivacyNotice.tsx", "utf8");
    assert.ok(terms.includes(shared));
    assert.ok(privacy.includes(shared));
    assert.equal(privacy.includes("opens the shared itinerary and its group conversations"), false);
  });

  it("says the same thing in Spanish and Hebrew", () => {
    const terms = readFileSync("lib/public-lang-copy.ts", "utf8");
    const privacy = readFileSync("lib/privacy-localized-copy.ts", "utf8");
    const es = "abre solo el itinerario compartido. No abre el chat familiar.";
    const he = "פותח רק את המסלול המשותף. הוא לא פותח את הצ׳אט המשפחתי.";
    assert.ok(terms.includes(es) && privacy.includes(es));
    assert.ok(terms.includes(he) && privacy.includes(he));
    assert.equal(privacy.includes("abre el itinerario compartido y sus conversaciones de grupo"), false);
    assert.equal(privacy.includes("פותח את המסלול המשותף ואת שיחות הקבוצה שלו"), false);
  });

  it("keeps chat behind an invitation, a signed-in account, or a personal-code door", () => {
    const access = readFileSync("lib/trip-group-access.ts", "utf8");
    assert.ok(access.includes("if (!family && !account) return { ok: false, status: 401"));
    const sharedPage = readFileSync("app/i/[shareId]/app/page.tsx", "utf8");
    assert.ok(sharedPage.includes('familyChatAccess={organizer ? "account" : "invite-required"}'));
    assert.ok(sharedPage.includes("travelerPreview"));
  });
});
