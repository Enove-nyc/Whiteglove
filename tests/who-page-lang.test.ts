import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { WHO_COPY, whoError, whoLang } from "@/lib/who-copy";
import { pageSource } from "./page-source";

// The "Who are you?" trip door follows ?lang=es or ?lang=he; English stays as it was.

const SERVER_MESSAGES = [
  "That code doesn't match this trip. Check it, or ask the organizer.",
  "That code was replaced. Ask the organizer for your current code.",
  "Your personal code was replaced. Enter your new code.",
  "This traveler's access was removed. Ask the organizer.",
  "Enter the 10-character personal code.",
  "Enter your personal code.",
  "Your trip could not be opened. Please try again.",
  "Please try again in a moment.",
  "Please open the trip again.",
  "Open your trip link again.",
  "This trip link is not active.",
  "Not available.",
  "Those details do not match our records.",
];

describe("Who are you? page language", () => {
  it("keeps only es and he, English otherwise", () => {
    assert.equal(whoLang("es"), "es");
    assert.equal(whoLang("he"), "he");
    assert.equal(whoLang("en"), "en");
    assert.equal(whoLang("fr"), "en");
    assert.equal(whoLang(undefined), "en");
  });
  it("English copy is the original wording", () => {
    const en = WHO_COPY.en;
    assert.equal(en.back, "Back");
    assert.equal(en.yourTrip, "Your trip");
    assert.equal(en.whoAreYou, "Who are you?");
    assert.equal(en.codeFor("Dina"), "Dina, enter your personal code");
    assert.equal(en.openTrip, "Open my trip");
    assert.equal(en.notRecognized, "That code was not recognized.");
    assert.equal(en.notName("Dina"), "Not Dina?");
    assert.equal(en.signInEmail, "Sign in with your email");
  });
  it("every visible string is translated in es and he", () => {
    const keys = ["back", "yourTrip", "whoAreYou", "loading", "notActive", "yourCode", "openTrip", "opening", "notRecognized", "helper", "haveAccount", "signInEmail", "instead"] as const;
    for (const lang of ["es", "he"] as const) {
      for (const k of keys) assert.notEqual(WHO_COPY[lang][k], WHO_COPY.en[k], lang + " " + k);
      assert.notEqual(WHO_COPY[lang].codeFor("Dina"), WHO_COPY.en.codeFor("Dina"));
      assert.notEqual(WHO_COPY[lang].notName("Dina"), WHO_COPY.en.notName("Dina"));
    }
    for (const k of keys) assert.match(WHO_COPY.he[k], /[\u0590-\u05FF]/, "he " + k);
  });
  it("translates the server's error messages, including wrong code and too many tries", () => {
    for (const lang of ["es", "he"] as const) {
      for (const m of SERVER_MESSAGES) assert.notEqual(whoError(m, lang), m, lang + ": " + m);
      assert.equal(whoError(SERVER_MESSAGES[0], "en"), SERVER_MESSAGES[0]);
    }
    assert.equal(whoError("Too many attempts. Try again in 3 minutes.", "es"), "Demasiados intentos. Inténtelo de nuevo en 3 minutos.");
    assert.equal(whoError("Too many attempts. Try again in 1 minute.", "es"), "Demasiados intentos. Inténtelo de nuevo en 1 minuto.");
    assert.equal(whoError("Too many attempts. Try again in about 2 hours.", "he"), "יותר מדי ניסיונות. נסו שוב בעוד כ-שעתיים.");
    assert.equal(whoError("Too many attempts. Try again in 3 minutes.", "en"), "Too many attempts. Try again in 3 minutes.");
    assert.equal(whoError("Something new.", "es"), "Something new.");
  });
  it("the server still sends the messages this page translates", () => {
    const src = ["lib/traveler-identity.ts", "lib/native-identity-http.ts", "app/api/trip-identity/who/route.ts", "app/api/trip-identity/claim/route.ts"].map((p) => readFileSync(p, "utf8")).join("\n");
    for (const m of SERVER_MESSAGES) assert.ok(src.includes(m), m);
  });
  it("both who pages set lang and dir, and pass the language on", () => {
    for (const p of ["app/t/[shareId]/who/page.tsx", "app/i/[shareId]/who/page.tsx"]) {
      // The markup is shared with the prebuilt copies (components/page-views/WhoView.tsx).
      const src = pageSource(p);
      assert.match(src, /whoLang\(\(await searchParams\)\.lang\)/);
      assert.match(src, /dir=\{lang === "he" \? "rtl" : "ltr"\}/);
      assert.match(src, /<WhoAreYou shareId=\{shareId\} lang=\{lang\} dir=/);
    }
  });
  it("uses American spelling and no beta, testing or advisor wording", () => {
    const all = JSON.stringify(WHO_COPY);
    assert.doesNotMatch(all, /travelling|organiser|\bbeta\b|testing|advisor/i);
  });
});
