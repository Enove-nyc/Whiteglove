import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { withKeptLang } from "@/lib/keep-trip-lang";

// ?lang=es or ?lang=he stays on links between public pages; English adds nothing.

describe("public page links keep the language", () => {
  it("adds es or he to a plain link, and keeps other query and hash", () => {
    assert.equal(withKeptLang("/about", "es"), "/about?lang=es");
    assert.equal(withKeptLang("/contact?topic=problem#form", "he"), "/contact?topic=problem&lang=he#form");
    assert.equal(withKeptLang("/app?enter=1", "es"), "/app?enter=1&lang=es");
  });
  it("adds nothing for English or an unknown language", () => {
    assert.equal(withKeptLang("/about", "en"), "/about");
    assert.equal(withKeptLang("/about", null), "/about");
    assert.equal(withKeptLang("/about", "fr"), "/about");
  });
  it("leaves a link that already names a language, and outside links, alone", () => {
    assert.equal(withKeptLang("/about?lang=he", "es"), "/about?lang=he");
    assert.equal(withKeptLang("https://example.com/", "es"), "https://example.com/");
  });
  it("is mounted on every page and only acts in the browser when the address asks for es or he", () => {
    const layout = readFileSync("app/layout.tsx", "utf8");
    assert.match(layout, /<KeepPublicLang \/>/);
    const src = readFileSync("components/KeepPublicLang.tsx", "utf8");
    assert.match(src, /^"use client";/);
    assert.match(src, /if \(!lang\) return;/);
    assert.match(src, /addEventListener\("click", onClick, true\)/);
    assert.doesNotMatch(src, /beta|advisor|testing/i);
  });
  it("the Hebrew back arrow on the Who are you? page uses the site's RTL mirror", () => {
    const src = readFileSync("components/companion/AppUtilityHeader.tsx", "utf8");
    assert.match(src, /rtl:-scale-x-100/);
    assert.doesNotMatch(src, /"inline-block -scale-x-100"/);
  });
});
