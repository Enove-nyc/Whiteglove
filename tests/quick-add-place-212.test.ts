import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseLocal, placeFromTitle, type ParseCtx } from "@/lib/quick-add/local-parse";
import { keptLang, langFromLocation, withKeptLang } from "@/lib/keep-trip-lang";

// Ported from the app's 2.1.2 tests (__tests__/vc121-quick-add-fixes.test.ts NAT-056 and
// __tests__/vc122-quick-add-fixes.test.ts "2.1.2 place extraction"), source commit 364ae03.
// The web fallback form uses the same lib/quick-add/local-parse.ts.

const ctx = (lang: ParseCtx["lang"] = "en"): ParseCtx => ({ start: "2027-03-01", end: "2027-03-07", today: "2027-03-03", timeZone: "Europe/Paris", lang });

describe("NAT-056: Place gets the place, the title stays whole", () => {
  it("English: at / in / to / @", () => {
    const p = parseLocal("Add dinner at Le Train Bleu tomorrow 7pm", ctx());
    assert.equal(p.draft.title, "Dinner at Le Train Bleu");
    assert.equal(p.draft.placeQuery, "Le Train Bleu");
    assert.equal(placeFromTitle("Lunch in Alfama"), "Alfama");
    assert.equal(placeFromTitle("Train to Porto"), "Porto");
    assert.equal(placeFromTitle("Drinks @ Harry's Bar"), "Harry's Bar");
    assert.equal(placeFromTitle("Visit to the Louvre"), "Louvre");
  });
  it("Spanish: en / a / al", () => {
    const p = parseLocal("Agregar cena en Le Train Bleu el martes a las 7 pm", ctx("es"));
    assert.equal(p.draft.title, "Cena en Le Train Bleu");
    assert.equal(p.draft.placeQuery, "Le Train Bleu");
    assert.equal(placeFromTitle("Tren a Porto"), "Porto");
    assert.equal(placeFromTitle("Visita al museo del Prado"), "Museo del Prado");
  });
  it("Hebrew: bet / lamed prefixes", () => {
    const p = parseLocal("הוסף ארוחת ערב בלה טריין בלו מחר", ctx("he"));
    assert.equal(p.draft.title, "ארוחת ערב בלה טריין בלו");
    assert.equal(p.draft.placeQuery, "לה טריין בלו");
    assert.equal(placeFromTitle("סיור למוזיאון ישראל"), "מוזיאון ישראל");
  });
  it("no connector: nothing is cut", () => {
    for (const s of ["Colosseum", "Le Train Bleu", "Dinner Le Train Bleu", "מוזיאון ישראל", "Museo del Prado"]) assert.equal(placeFromTitle(s), s);
    assert.equal(parseLocal("Colosseum Monday 6pm", ctx()).draft.placeQuery, "Colosseum");
  });
  it("a connector without a leading activity word is kept", () => {
    assert.equal(placeFromTitle("Coffee shop in Paris"), "Coffee shop in Paris");
  });
});

describe("2.1.2 place extraction", () => {
  const P = (title: string, lang: ParseCtx["lang"] = "en") => parseLocal(title, ctx(lang)).draft;
  it("English", () => {
    assert.equal(placeFromTitle("Coffee with Dana at Cafe Marly"), "Cafe Marly");
    assert.equal(placeFromTitle("Tour of the Louvre"), "Louvre");
    assert.equal(placeFromTitle("Tickets for Versailles"), "Versailles");
    assert.equal(placeFromTitle("Dinner at Le Train Bleu"), "Le Train Bleu");
  });
  it("Lunch at noon at X: readable title, Place X", () => {
    const d = P("Lunch at noon at Cafe Marly");
    assert.equal(d.title, "Lunch at Cafe Marly");
    assert.equal(d.placeQuery, "Cafe Marly");
    assert.equal(d.start, "12:00");
  });
  it("Spanish", () => {
    assert.equal(placeFromTitle("Café con Dana en Café Marly"), "Café Marly");
    assert.equal(placeFromTitle("Visita al Prado"), "Prado");
    assert.equal(placeFromTitle("Entradas para el Prado"), "Prado");
    const d = P("Almuerzo al mediodía en el Prado", "es");
    assert.equal(d.title, "Almuerzo en el Prado");
    assert.equal(d.placeQuery, "Prado");
  });
  it("Hebrew: hyphen and attached prefix", () => {
    assert.equal(placeFromTitle("קפה ב-ארומה"), "ארומה");
    assert.equal(placeFromTitle("ל-X"), "X");
    assert.equal(placeFromTitle("טיול לX"), "X");
    assert.equal(placeFromTitle("טיול למוזיאון ישראל"), "מוזיאון ישראל");
    assert.equal(placeFromTitle("קפה בלה טריין בלו"), "לה טריין בלו");
    assert.equal(placeFromTitle("סיור בבית לחם"), "בית לחם");
  });
  it("must not be stripped", () => {
    for (const s of ["Colosseum", "Le Train Bleu", "Lunch with Dana", "Tour", "לטרון", "בית לחם"]) assert.equal(placeFromTitle(s), s);
    assert.equal(placeFromTitle("טיול לטרון"), "טיול לטרון");
    assert.equal(placeFromTitle("Cafe Marly with Dana"), "Cafe Marly with Dana");
    assert.equal(P("Colosseum Monday 6pm").placeQuery, "Colosseum");
  });
});

describe("the trip door keeps ?lang through the personal code", () => {
  it("keeps only es and he", () => {
    assert.equal(keptLang("es"), "es");
    assert.equal(keptLang("he"), "he");
    assert.equal(keptLang("en"), null);
    assert.equal(keptLang(undefined), null);
    assert.equal(langFromLocation(), null);
  });
  it("adds the language to the path opened after the code", () => {
    assert.equal(withKeptLang("/t/abc/app", "es"), "/t/abc/app?lang=es");
    assert.equal(withKeptLang("/t/abc/who", "he"), "/t/abc/who?lang=he");
    assert.equal(withKeptLang("/t/abc/app?screen=messages", "he"), "/t/abc/app?screen=messages&lang=he");
    assert.equal(withKeptLang("/t/abc/app?lang=es", "he"), "/t/abc/app?lang=es");
    assert.equal(withKeptLang("/t/abc/app", "en"), "/t/abc/app");
    assert.equal(withKeptLang("/t/abc/app", null), "/t/abc/app");
    assert.equal(withKeptLang("https://example.com/", "es"), "https://example.com/");
    assert.equal(withKeptLang("//example.com/", "es"), "//example.com/");
  });
});

// Web only, a deliberate difference from app 2.1.2: for/para (Hebrew lamed) followed by a party size is not a
// place connector, and the last at/in/en (Hebrew bet) connector after it gives the place.
describe("party sizes after for/para are not places (web)", () => {
  it("English: Table for two at Nobu", () => {
    assert.equal(placeFromTitle("Table for two at Nobu"), "Nobu");
    assert.equal(placeFromTitle("Table for 2 at Nobu"), "Nobu");
    assert.equal(placeFromTitle("Table for two"), "Table for two");
    assert.equal(placeFromTitle("Tickets for Versailles"), "Versailles");
  });
  it("Spanish: Cena para dos en Casa Lucio", () => {
    assert.equal(placeFromTitle("Cena para dos en Casa Lucio"), "Casa Lucio");
    assert.equal(placeFromTitle("Mesa para dos"), "Mesa para dos");
  });
  it("Hebrew: הזמנה לשניים במסעדת נובו", () => {
    assert.equal(placeFromTitle("הזמנה לשניים במסעדת נובו"), "מסעדת נובו");
    assert.equal(placeFromTitle("ארוחת ערב לשניים בנובו"), "נובו");
    assert.equal(placeFromTitle("ארוחת ערב לשניים בבית לחם"), "בית לחם");
    assert.equal(placeFromTitle("טיול לטרון"), "טיול לטרון");
  });
});
