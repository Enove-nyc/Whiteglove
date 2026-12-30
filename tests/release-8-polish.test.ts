import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COMMENT_SELECTOR_COPY, localizeCommentFlightRoute, localizeTripUpdateText } from "../lib/ui-i18n";
import { localizePlannerPhrase } from "../lib/planner-i18n";
import { isPreviewErrorTestAllowed } from "../lib/preview-error-test";
import { isAnonymousShareRequest, shareEdgeCacheKey } from "../lib/light-share-html";

describe("release-8 polish: account updates, share comment selector, planner dates, error-test gate, share cache security", () => {
  it("applies full-phrase translations before word-level verbs (no Spanglish/Heblish)", () => {
    assert.equal(localizeTripUpdateText("Trip updated", "es"), "Viaje actualizado");
    assert.equal(localizeTripUpdateText("Trip updated", "he"), "הטיול עודכן");
    assert.equal(localizeTripUpdateText("Itinerary updated", "es"), "Itinerario actualizado");
    assert.equal(localizeTripUpdateText("Itinerary updated", "he"), "המסלול עודכן");
    assert.equal(localizeTripUpdateText("Schedule updated", "es"), "Horario actualizado");
    assert.equal(localizeTripUpdateText("Schedule updated", "he"), "לוח הזמנים עודכן");
    assert.equal(localizeTripUpdateText("Flight updated", "es"), "Vuelo actualizado");
    assert.equal(localizeTripUpdateText("Flight updated", "he"), "הטיסה עודכנה");
    assert.equal(localizeTripUpdateText("Hotel updated", "es"), "Alojamiento actualizado");
    assert.equal(localizeTripUpdateText("Hotel updated", "he"), "הלינה עודכנה");
    assert.equal(localizeTripUpdateText("An evening walk along Bellagio's lakefront updated.", "es"), "An evening walk along Bellagio's lakefront actualizado.");
    assert.equal(localizeTripUpdateText("An evening walk along Bellagio's lakefront updated.", "he"), "An evening walk along Bellagio's lakefront עודכן.");
  });

  it("localizes pickup-time and bookmark activity lines in ES and HE", () => {
    assert.equal(
      localizeTripUpdateText("Airport transfer pickup time 09:30 → 10:15.", "es"),
      "Airport transfer: hora de recogida 09:30 → 10:15.",
    );
    assert.equal(
      localizeTripUpdateText("Airport transfer pickup time 09:30 → 10:15.", "he"),
      "Airport transfer: שעת איסוף 09:30 → 10:15.",
    );
    assert.equal(
      localizeTripUpdateText("[TEST] cold-start bookmark removed.", "es"),
      "[TEST] cold-start bookmark eliminado.",
    );
    assert.equal(
      localizeTripUpdateText("[TEST] cold-start bookmark removed.", "he"),
      "[TEST] cold-start bookmark הוסר.",
    );
  });

  it("localizes share comment selector labels and flight arrows in ES and HE", () => {
    assert.equal(COMMENT_SELECTOR_COPY.he.ariaLabel, "על מה ההערה");
    assert.equal(COMMENT_SELECTOR_COPY.es.ariaLabel, "Sobre qué es");
    assert.equal(localizeCommentFlightRoute("New York (JFK)", "Milan (MXP)", "he"), "טיסה: ניו יורק (JFK) ← מילאנו (MXP)");
    assert.equal(localizeCommentFlightRoute("New York (JFK)", "Milan (MXP)", "es"), "Vuelo Nueva York (JFK) → Milán (MXP)");
  });

  it("routes month-before-day dates through Intl in ES and HE planner lines", () => {
    assert.equal(localizePlannerPhrase("junio 13", "es"), "13 de junio");
    assert.equal(localizePlannerPhrase("June 13", "es"), "13 de junio");
    assert.equal(localizePlannerPhrase("June 13", "he"), "13 ביוני");
    assert.equal(localizePlannerPhrase("Free time — about 3 h", "es"), "Tiempo libre — aprox. 3 h");
    assert.equal(localizePlannerPhrase("Free time — about 3 h", "he"), "זמן חופשי — כ-3 שעות");
    assert.equal(localizePlannerPhrase("Schedule", "es"), "Horario");
    assert.equal(localizePlannerPhrase("Schedule", "he"), "לוח זמנים");
  });

  it("allows /__wg/error-test only on preview Workers and rejects production", () => {
    assert.equal(isPreviewErrorTestAllowed("1", "web-release-8-whiteglove.whitegloveitineraries.workers.dev"), true);
    assert.equal(isPreviewErrorTestAllowed("1", "www.whitegloveitineraries.com"), false);
    assert.equal(isPreviewErrorTestAllowed("1", "whitegloveitineraries.com"), false);
    assert.equal(isPreviewErrorTestAllowed("1", "www.whiteglovekoshertravel.com"), false);
    assert.equal(isPreviewErrorTestAllowed(undefined, "web-release-8-whiteglove.whitegloveitineraries.workers.dev"), false);
    assert.equal(isPreviewErrorTestAllowed("1", ""), false);
  });

  it("restricts share edge cache and pre-Redis TTL strictly to anonymous signed-out requests", () => {
    assert.equal(isAnonymousShareRequest(new Request("https://example.com/i/abc")), true);
    assert.equal(isAnonymousShareRequest(new Request("https://example.com/i/abc", { headers: { cookie: "wg-lang=he; wg-theme=dark" } })), true);
    assert.equal(isAnonymousShareRequest(new Request("https://example.com/i/abc", { headers: { cookie: "wg_account=tok123" } })), false);
    assert.equal(isAnonymousShareRequest(new Request("https://example.com/i/abc", { headers: { cookie: "wg-lang=he; wg_account=tok123" } })), false);
    assert.equal(isAnonymousShareRequest(new Request("https://example.com/i/abc", { headers: { cookie: "wg_traveler=door456" } })), false);
    assert.equal(isAnonymousShareRequest(new Request("https://example.com/i/abc", { headers: { cookie: "wg_admin=adm789" } })), false);
    assert.equal(isAnonymousShareRequest(new Request("https://example.com/i/abc", { headers: { authorization: "Bearer secret" } })), false);
    assert.equal(isAnonymousShareRequest(new Request("https://example.com/i/abc", { headers: { cookie: "any_other_session=1" } })), false);

    assert.notEqual(shareEdgeCacheKey("trip1", "en"), shareEdgeCacheKey("trip1", "he"));
    assert.notEqual(shareEdgeCacheKey("trip1", "he"), shareEdgeCacheKey("trip2", "he"));
    assert.ok(shareEdgeCacheKey("trip1", "he").includes("/anon/"));
  });
});
