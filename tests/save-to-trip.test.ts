import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { safeBookingUrl } from "../lib/save-booking-url";
import { bookmarkletHref, serveSavePage } from "../lib/light-save-page";

test("booking url accepts http and https only", () => {
  assert.equal(safeBookingUrl("https://example.com/booking"), "https://example.com/booking");
  assert.equal(safeBookingUrl("http://example.com/a"), "http://example.com/a");
  assert.equal(safeBookingUrl("javascript:alert(1)"), null);
  assert.equal(safeBookingUrl("data:text/html,hi"), null);
  assert.equal(safeBookingUrl("ftp://example.com"), null);
  assert.equal(safeBookingUrl("https://example.com/" + "a".repeat(2000)), null);
});

test("extension manifest uses activeTab only", () => {
  const manifest = JSON.parse(readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8"));
  assert.deepEqual(manifest.permissions, ["activeTab"]);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.equal(manifest.name, "White Glove Itineraries");
  assert.equal(manifest.manifest_version, 3);
});

test("privacy strings cover the extension and bookmark", () => {
  const en = readFileSync(new URL("../components/page-views/PrivacyView.tsx", import.meta.url), "utf8");
  const loc = readFileSync(new URL("../lib/privacy-localized-copy.ts", import.meta.url), "utf8");
  assert.match(en, /only when you click/);
  assert.match(en, /Nothing is read in the background/);
  assert.match(en, /do not sell or share/);
  assert.match(loc, /solo cuando usted hace clic/);
  assert.match(loc, /No se lee nada en segundo plano/);
  assert.match(loc, /No vendemos ni compartimos/);
  assert.match(loc, /רק כשאתם לוחצים/);
  assert.match(loc, /שום דבר לא נקרא ברקע/);
  assert.match(loc, /לא מוכרים ולא משתפים/);
  assert.doesNotMatch(en, /\bbeta\b|\badvisor\b/i);
});

test("bookmarklet only opens the save page", () => {
  const href = bookmarkletHref("https://www.whitegloveitineraries.com");
  assert.match(href, /^javascript:/);
  assert.match(href, /window\.open/);
  assert.match(href, /encodeURIComponent\(location\.href\)/);
  assert.match(href, /encodeURIComponent\(document\.title\)/);
  assert.match(href, /encodeURIComponent\(String\(getSelection\(\)\)\)/);
  assert.doesNotMatch(href, /appendChild|createElement|eval/);
});

test("save page rejects a javascript url", async () => {
  const res = await serveSavePage(new Request("https://www.whitegloveitineraries.com/save?url=javascript:alert(1)&lang=he"));
  assert.ok(res);
  const html = await res!.text();
  assert.match(html, /dir="rtl"/);
  assert.match(html, /"bad":true/);
  assert.doesNotMatch(html, /javascript:alert/);
});
