import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { COMMENT_SELECTOR_COPY, localizeCommentFlightRoute, localizeTripUpdateText } from "../lib/ui-i18n";
import { localizePlannerPhrase } from "../lib/planner-i18n";
import { isPreviewErrorTestAllowed } from "../lib/preview-error-test";

describe("release-8 polish: account updates, share comment selector, planner dates, error-test gate", () => {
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
});
