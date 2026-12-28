import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { LOGIN_COPY } from "@/lib/login-copy";
import { NAV_COPY, NAV_CHROME, PUBLIC_LANG_COPY } from "@/lib/public-lang-copy";

describe("signup, login and nav copy", () => {
  it("has Hebrew and Spanish for every login key", () => {
    const keys = Object.keys(LOGIN_COPY.en);
    assert.ok(keys.length > 20);
    for (const lang of ["es", "he"] as const) {
      for (const key of keys) {
        const value = LOGIN_COPY[lang][key as keyof typeof LOGIN_COPY.en];
        assert.equal(typeof value, "string", lang + " " + key);
        assert.ok(value.trim().length > 0, lang + " " + key);
        if (key !== "agreeAfter") assert.notEqual(value, LOGIN_COPY.en[key as keyof typeof LOGIN_COPY.en], lang + " " + key + " is still English");
      }
    }
    assert.match(LOGIN_COPY.he.createAccount, /[\u0590-\u05FF]/);
    assert.match(LOGIN_COPY.he.logIn, /[\u0590-\u05FF]/);
  });

  it("translates the bottom nav in Hebrew and Spanish", () => {
    const nav = readFileSync("lib/public-lang-copy.ts", "utf8");
    assert.match(nav, /templates: "תבניות"/);
    assert.match(nav, /booking: "חיפוש נסיעה"/);
    assert.match(nav, /signIn: "התחברות"/);
    assert.match(nav, /templates: "Plantillas"/);
    assert.match(nav, /signIn: "Iniciar sesión"/);
    assert.match(readFileSync("components/LoginForm.tsx", "utf8"), /LOGIN_COPY\[lang\]/);
  });

  it("has every bottom-nav label in Hebrew and Spanish", () => {
    for (const lang of ["es", "he"] as const) {
      for (const key of Object.keys(NAV_COPY.en) as Array<keyof typeof NAV_COPY.en>) {
        const value = NAV_COPY[lang][key];
        assert.ok(value && value.trim(), lang + " nav " + key);
        assert.notEqual(value, NAV_COPY.en[key], lang + " nav " + key + " is still English");
      }
      for (const key of Object.keys(NAV_CHROME.en) as Array<keyof typeof NAV_CHROME.en>) {
        const value = NAV_CHROME[lang][key];
        assert.ok(value && value.trim(), lang + " chrome " + key);
        assert.notEqual(value, NAV_CHROME.en[key], lang + " chrome " + key + " is still English");
      }
    }
    for (const label of ["Sign in", "Ask AI", "Find travel", "Templates", "Itinerary", "Create an account", "Forgot password?"]) {
      assert.ok(PUBLIC_LANG_COPY.he[label], "he missing " + label);
      assert.ok(PUBLIC_LANG_COPY.es[label], "es missing " + label);
      assert.match(PUBLIC_LANG_COPY.he[label], /[\u0590-\u05FF]/, "he " + label);
      assert.notEqual(PUBLIC_LANG_COPY.es[label], label, "es " + label + " is still English");
    }
  });
});
