import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { discoveryPhotos } from "@/data/discovery-photos.generated";
import { PUBLIC_PHOTO_CREDITS } from "@/data/public-photo-credits";
import { SAMPLE_ITINERARIES } from "@/data/sample-itineraries";

describe("photo credits live at /terms#photo-credits", () => {
  it("credits every picture the public template cards show, exactly as recorded", () => {
    const shown = SAMPLE_ITINERARIES.map((s) => discoveryPhotos.city[`${s.city.toLowerCase().split(/,| & /)[0]}|${s.country.toLowerCase()}`]);
    shown.push(discoveryPhotos.attraction["lake-como"]);
    for (const photo of shown.filter(Boolean)) {
      const recorded = discoveryPhotos.credits[photo.creditId];
      const credit = PUBLIC_PHOTO_CREDITS.find((c) => c.id === photo.creditId);
      assert.ok(credit, `no credit for ${photo.alt}`);
      for (const key of ["title", "author", "license", "licenseUrl", "sourcePage", "changes"] as const) assert.equal(credit[key], recorded[key], `${photo.alt}: ${key}`);
    }
  });

  it("gives every credit what its license asks: creator, original, license link and changes", () => {
    for (const credit of PUBLIC_PHOTO_CREDITS) {
      assert.ok(credit.author && credit.title && credit.changes, credit.id);
      assert.match(credit.sourcePage, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      assert.match(credit.licenseUrl, /^https?:\/\/creativecommons\.org\//);
    }
    assert.ok(PUBLIC_PHOTO_CREDITS.some((c) => c.author === "Ray in Manila" && c.license === "CC BY 2.0"));
  });

  it("is on the Terms page outside the owner's edit, and no public page shows a credit line", () => {
    const terms = readFileSync("components/page-views/TermsView.tsx", "utf8");
    assert.equal((terms.match(/<PhotoCredits \/>/g) ?? []).length, 2, "built-in and owner-edited Terms both carry it");
    assert.match(readFileSync("components/PhotoCredits.tsx", "utf8"), /id="photo-credits"/);
    assert.match(readFileSync("components/Footer.tsx", "utf8"), /href: "\/terms#photo-credits"/);
    for (const file of ["components/ItinerariesHome.tsx", "components/ItineraryTemplateExplorer.tsx", "app/sample-itineraries/page.tsx"]) {
      assert.doesNotMatch(readFileSync(file, "utf8"), /Ray in Manila|CC BY|DiscoveryPhotoCredits|Destination photography|discovery-photography/, file);
    }
  });
});
