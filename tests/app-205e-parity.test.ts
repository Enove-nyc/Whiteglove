import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { isolateLatin, localizeNote, localizeTitle, localizeWalk, zoneName } from "@/lib/trip-wallet-copy";
import AndroidAppStatus from "@/components/AndroidAppStatus";
import { ANDROID_PLAY_STORE_URL } from "@/lib/android-app";
import { ITINERARIES_DESCRIPTION, ITINERARIES_TITLE } from "@/lib/itineraries-discovery";

const FSI = "\u2068", PDI = "\u2069";

describe("batch 205e: time zone names", () => {
  it("names zones in plain words in English, like Spanish and Hebrew", () => {
    assert.equal(zoneName("America/New_York", "en"), "Eastern Time");
    assert.equal(zoneName("Europe/Rome", "en"), "Central European Time");
    assert.match(zoneName("America/New_York", "es"), /orient/i);
    assert.match(zoneName("America/New_York", "he"), /המזרחי/);
  });
  it("never shows a raw id or an offset, and names UTC in every language", () => {
    for (const lang of ["en", "es", "he"] as const) {
      for (const z of ["America/New_York", "Europe/Rome", "Asia/Tokyo", "Pacific/Auckland", "America/Argentina/Buenos_Aires"]) {
        assert.doesNotMatch(zoneName(z, lang), /\/|GMT|UTC/, z + " " + lang);
      }
      for (const z of ["UTC", "Etc/UTC", "GMT", "Etc/GMT"]) {
        assert.doesNotMatch(zoneName(z, lang), /GMT|\d/, z + " " + lang);
      }
    }
    assert.equal(zoneName("UTC", "en"), "UTC");
    assert.equal(zoneName("Etc/UTC", "he"), "שעון אוניברסלי");
    assert.equal(zoneName("UTC", "es"), "hora universal");
  });
  it("uses the friendly name in the day header and the next-up card", () => {
    const src = readFileSync("components/companion/FamilyTripShell.tsx", "utf8");
    assert.doesNotMatch(src, /timeZone\.replaceAll/);
  });
});

describe("batch 205e: Hebrew Latin runs", () => {
  it("isolates Latin text with apostrophes, & and brackets inside Hebrew", () => {
    assert.equal(isolateLatin("מלון Place d'Armes, 78000 Versailles", "he"), "מלון " + FSI + "Place d'Armes, 78000 Versailles" + PDI);
    assert.equal(isolateLatin("כותרת [TEST] Paris & Rome", "he"), "כותרת " + FSI + "[TEST] Paris & Rome" + PDI);
    assert.equal(isolateLatin("נחיתה בMilan (MXP)", "he"), "נחיתה ב" + FSI + "Milan (MXP)" + PDI);
  });
  it("leaves Latin-only text, English and Spanish unchanged", () => {
    assert.equal(isolateLatin("Place d'Armes, Versailles", "he"), "Place d'Armes, Versailles");
    assert.equal(isolateLatin("מלון Place d'Armes", "en"), "מלון Place d'Armes");
    assert.equal(isolateLatin("Hotel d'Armes y más", "es"), "Hotel d'Armes y más");
  });
  it("isolates a Latin hotel name in a Hebrew check-in title", () => {
    assert.ok(localizeTitle("Check in · Ben & Jerry's", "he").includes(FSI + "Ben & Jerry's" + PDI));
  });
});

describe("batch 205e: stay detail shows its place once", () => {
  it("hides the line under the title when the Where row repeats it", () => {
    const src = readFileSync("components/companion/CompanionApp.tsx", "utf8");
    assert.match(src, /!subtitleRepeatsRow\(act\.place, actRows\)/);
  });
});

describe("batch 205e: Google Play button and homepage wording", () => {
  it("shows a Get it on Google Play button to the listing", () => {
    const html = renderToStaticMarkup(createElement(AndroidAppStatus));
    assert.match(html, /Get it on Google Play/);
    assert.ok(html.includes('href="' + ANDROID_PLAY_STORE_URL + '"'));
    assert.doesNotMatch(html, /coming soon|beta|testing/i);
  });
  it("redirects /android-beta permanently to Google Play", () => {
    const src = readFileSync("middleware.ts", "utf8");
    assert.match(src, /pathname === "\/android-beta"\) \{\s*return NextResponse\.redirect\(ANDROID_PLAY_STORE_URL, 301\)/);
  });
  it("drops the planner title and any beta or coming soon wording", () => {
    assert.doesNotMatch(ITINERARIES_TITLE + " " + ITINERARIES_DESCRIPTION, /planner|coming soon|beta/i);
    for (const f of ["components/AndroidAppStatus.tsx", "components/ItinerariesHome.tsx", "lib/itineraries-discovery.ts"]) {
      assert.doesNotMatch(readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""), /coming soon|\bbeta\b/i, f);
    }
  });
});

describe("PR 549 follow-up: wallet sync line zone", () => {
  it("names the viewer's own zone in plain words in EN, ES and HE, never a raw offset", async () => {
    const { formatSync, viewerZone, zoneName } = await import("@/lib/trip-wallet-copy");
    for (const lang of ["en", "es", "he"] as const) {
      const local = formatSync("2026-12-14T22:42:00Z", lang, true);
      assert.ok(local.endsWith(" " + zoneName(viewerZone(), lang)), lang + ": " + local);
      assert.doesNotMatch(local, /GMT[+\-−]?\d|UTC[+\-−]\d/, lang + ": " + local);
      const server = formatSync("2026-12-14T22:42:00Z", lang, false);
      assert.doesNotMatch(server, /GMT/, lang + ": " + server);
    }
    assert.equal(zoneName("America/New_York", "en"), "Eastern Time");
    assert.match(zoneName("America/New_York", "es"), /hora oriental/);
    assert.match(zoneName("America/New_York", "he"), /המזרחי/);
  });
});

describe("PR 549 follow-up: detail screen eyebrow", () => {
  const stay = { kind: "rest", title: "Check in · A hotel on the lakefront in Bellagio", event: { kind: "lodging" } };
  const flight = { kind: "travel", title: "New York (JFK) → Milan (MXP)", event: { kind: "flight" } };
  const land = { kind: "travel", title: "Land at Milan (MXP)" };
  const activity = { kind: "sight", title: "Lake Como by boat", event: { kind: "activity" } };
  it("labels a stay check-in as a hotel check-in, not 'Nothing planned'", async () => {
    const { detailKindLabel } = await import("@/lib/trip-wallet-copy");
    assert.equal(detailKindLabel(stay, "en"), "Stay");
    assert.equal(detailKindLabel(stay, "es"), "Registro en el hotel");
    assert.equal(detailKindLabel(stay, "he"), "צ׳ק־אין במלון");
    assert.equal(detailKindLabel({ kind: "rest", title: "Check in · Hotel" }, "en"), "Stay");
  });
  it("labels flights and landings as flights, and activities as activities", async () => {
    const { detailKindLabel } = await import("@/lib/trip-wallet-copy");
    assert.deepEqual(["en", "es", "he"].map(l => detailKindLabel(flight, l as "en")), ["Flight", "Vuelo", "טיסה"]);
    assert.deepEqual(["en", "es", "he"].map(l => detailKindLabel(land, l as "en")), ["Flight", "Vuelo", "טיסה"]);
    assert.deepEqual(["en", "es", "he"].map(l => detailKindLabel(activity, l as "en")), ["Activity", "Actividad", "פעילות"]);
  });
  it("keeps open days, meals and Shabbos, and shows nothing for an unknown kind", async () => {
    const { detailKindLabel } = await import("@/lib/trip-wallet-copy");
    assert.equal(detailKindLabel({ kind: "rest", title: "An open day" }, "en"), "Nothing planned");
    assert.equal(detailKindLabel({ kind: "meal" }, "es"), "Comida");
    assert.equal(detailKindLabel({ kind: "shabbos" }, "he"), "שבת");
    assert.equal(detailKindLabel({ kind: "mystery" }, "en"), "");
  });
  it("is used by the detail screen", () => {
    assert.match(readFileSync("components/companion/CompanionApp.tsx", "utf8"), /familyNavigation \? detailKindLabel\(act, callLang \?\? "en"\)/);
  });
});

describe("P549-01: landing detail repeats 'By air' under the title in ES/HE", () => {
  it("hides the subtitle when the Where row shows the same raw place, whatever the language", async () => {
    const { subtitleRepeatsRow } = await import("@/lib/trip-wallet-copy");
    const { TRIP_COPY } = await import("@/lib/trip-page-copy");
    for (const lang of ["en", "es", "he"] as const) {
      // the landing's Where row: raw "By air", shown translated
      const rows = [{ raw: undefined }, { raw: "By air" }];
      assert.equal(subtitleRepeatsRow("By air", rows), true, lang);
      assert.equal(subtitleRepeatsRow("Bellagio, Lake Como", [{ raw: "Bellagio, Lake Como" }]), true, lang);
      assert.equal(subtitleRepeatsRow("Bellagio, Lake Como", [{ raw: "Lenno" }]), false, lang);
      assert.equal(subtitleRepeatsRow("", rows), false, lang);
    }
    assert.equal(TRIP_COPY.es.byAir, "En avión");
    assert.equal(TRIP_COPY.he.byAir, "בטיסה");
  });
  it("the detail screen uses the raw comparison, not the translated label", () => {
    const src = readFileSync("components/companion/CompanionApp.tsx", "utf8");
    assert.match(src, /!subtitleRepeatsRow\(act\.place, actRows\)/);
    assert.doesNotMatch(src, /actRows\.some\(r => r\.value === act\.place\)/);
    assert.match(src, /byAir : act\.place, raw: act\.place \}/);
  });
});

describe("P549 Hebrew: generated titles and notes carry the Latin isolate themselves", () => {
  it("wraps the Latin place in a Hebrew landing title, parentheses included, exactly once", () => {
    assert.equal(localizeTitle("Land at Milan (MXP)", "he"), "נחיתה במילאנו " + FSI + "(MXP)" + PDI);
    assert.equal(localizeTitle("Land at New York (JFK)", "he"), "נחיתה בניו יורק " + FSI + "(JFK)" + PDI);
    const once = localizeTitle("Land at Milan (MXP)", "he");
    assert.equal(isolateLatin(once, "he"), once);
    assert.equal(once.split(FSI).length, 2);
  });
  it("wraps the Latin name in a Hebrew check-in title, and leaves departure routes and English/Spanish alone", () => {
    assert.equal(localizeTitle("Check in · A hotel on the lakefront in Bellagio", "he"), "צ׳ק־אין · " + FSI + "A hotel on the lakefront in Bellagio" + PDI);
    assert.equal(localizeTitle("Check in · Where you are staying", "he"), "צ׳ק־אין · איפה שוהים");
    assert.equal(localizeTitle("New York (JFK) → Milan (MXP)", "he"), "ניו יורק " + FSI + "(JFK)" + PDI + " ← מילאנו " + FSI + "(MXP)" + PDI);
    assert.equal(localizeTitle("Land at Milan (MXP)", "es"), "Aterrizaje en Milán (MXP)");
    assert.equal(localizeTitle("Check in · Hotel Roma", "es"), "Entrada · Hotel Roma");
    assert.equal(localizeTitle("Land at Milan (MXP)", "en"), "Land at Milan (MXP)");
  });
  it("wraps the Latin reference and the walking minutes inside the generated Hebrew note and walk line", () => {
    assert.equal(localizeNote("Reference ABC123.", "he"), "אסמכתה " + FSI + "ABC123" + PDI + ".");
    assert.equal(localizeNote("Reference ABC123.", "es"), "Referencia ABC123.");
    assert.equal(localizeWalk("≈8 min from the last stop", "he"), "≈" + FSI + "8" + PDI + " דק׳ מהעצירה הקודמת");
    assert.equal(localizeWalk("≈8 min from the last stop", "es"), "≈8 min desde la última parada");
    const note = localizeNote("Reference ABC123.", "he");
    assert.equal(isolateLatin(note, "he"), note);
  });
});
