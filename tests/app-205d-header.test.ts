import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FamilyTripShell, FamilyAccount } from "../components/companion/FamilyTripShell";
import { formatHeaderRange } from "../lib/trip-wallet-copy";
import { SHELL_COPY, TRIP_COPY } from "../lib/trip-page-copy";

const base = { preview: false, offline: false, unread: false, updates: false, go: () => {}, back: () => {}, children: null };
const shell = (props: Record<string, unknown>) => renderToStaticMarkup(createElement(FamilyTripShell, { ...base, screen: "home", tripTitle: "Paris: six days", ...props } as never));

test("header dates use the app's strings in EN, ES and HE", () => {
  assert.equal(formatHeaderRange("2026-12-12", "2026-12-17", "en"), "12 – 17 December 2026");
  assert.equal(formatHeaderRange("2026-12-12", "2026-12-17", "es"), "12 – 17 de diciembre de 2026");
  assert.equal(formatHeaderRange("2026-12-12", "2026-12-17", "he"), "12 – 17 בדצמבר 2026");
  assert.match(formatHeaderRange("2026-12-30", "2027-01-03", "en"), /^30 December 2026 – 3 January 2027$/);
  assert.equal(formatHeaderRange(undefined, "2026-12-17", "en"), "");
  assert.equal(formatHeaderRange("not a date", "2026-12-17", "es"), "");
});

test("every tab shows the trip name with dates under it, never a person chip, greeting or tab title", () => {
  for (const screen of ["home", "messages", "wallet", "profile"]) {
    const html = shell({ screen, dates: "12 – 17 December 2026", callLang: "en" });
    assert.match(html, /data-testid="header-trip-name"[^>]*>Paris: six days</);
    assert.match(html, /data-testid="header-trip-dates"[^>]*>12 – 17 December 2026</);
    assert.doesNotMatch(html, /header-person|Hi,|Family Trip|Family chat|>Wallet<\/h1>|>You<\/h1>/);
    assert.equal(html.match(/<h1/g)?.length, 1);
  }
});

test("the name is one line with an ellipsis and bidi-safe (dir=auto), the dates the same", () => {
  const html = shell({ tripTitle: "הטיול המשפחתי הגדול של משפחת כהן ברחבי אירופה בקיץ", dates: "12 – 17 בדצמבר 2026", callLang: "he" });
  assert.match(html, /<h1 dir="auto"[^>]*class="[^"]*\btruncate\b/);
  assert.match(html, /<p dir="auto" data-testid="header-trip-dates"[^>]*class="[^"]*\btruncate\b/);
  assert.match(html, /dir="rtl"/);
});

test("no trip open: the header says White Glove, with no dates", () => {
  for (const lang of ["en", "es", "he"] as const) {
    const html = shell({ tripTitle: "", dates: "12 – 17 December 2026", callLang: lang });
    assert.match(html, /data-testid="header-trip-name"[^>]*>White Glove</);
    assert.doesNotMatch(html, /header-trip-dates/);
    assert.equal(SHELL_COPY[lang].brand, "White Glove");
  }
});

test("the bell and the trip switcher stay at the top right with their ids", () => {
  const html = shell({ callLang: "es", updates: true });
  assert.match(html, /id="open-switcher"[^>]*aria-label="Todos los viajes"/);
  assert.match(html, /id="open-trip-notifications"/);
  assert.ok(html.indexOf('id="open-switcher"') > html.indexOf("header-trip-name"));
  assert.ok(html.indexOf('id="open-trip-notifications"') > html.indexOf('id="open-switcher"'));
  assert.doesNotMatch(html, /Back|Atrás/);
  assert.match(shell({ screen: "alerts", callLang: "en" }), /aria-label="Back"/);
});

test("the You tab opens with the avatar and name, leading to the profile when there is one", () => {
  const withProfile = renderToStaticMarkup(createElement(FamilyAccount, { name: "Dina Preview", profileHref: "/app/settings", preview: false, signedIn: true, onWallet: () => {}, onUpdates: () => {} }));
  assert.match(withProfile, /^<div[^>]*><a data-testid="you-profile"[^>]*href="\/app\/settings"/);
  assert.match(withProfile, /data-testid="you-avatar"[^>]*>DP</);
  assert.match(withProfile, /data-testid="you-name"[^>]*>Dina Preview</);
  assert.match(withProfile, /Edit profile/);
  const noProfile = renderToStaticMarkup(createElement(FamilyAccount, { name: "Moshe Preview", preview: false, signedIn: false, onWallet: () => {}, onUpdates: () => {} }));
  assert.doesNotMatch(noProfile, /data-testid="you-profile"/);
  assert.match(noProfile, /data-testid="you-name"[^>]*>Moshe Preview</);
  for (const lang of ["en", "es", "he"] as const) assert.ok(TRIP_COPY[lang].editProfile.length > 3);
});

test("CompanionApp passes the trip dates and no person or tab title to the shell", () => {
  const app = readFileSync("components/companion/CompanionApp.tsx", "utf8");
  assert.match(app, /formatHeaderRange\(days\[0\]\?\.date, days\[days\.length - 1\]\?\.date, tripLang\)/);
  assert.match(app, /<FamilyTripShell screen=\{st\.screen\} tripTitle=\{trip\.tripTitle\} dates=\{headerDates\}/);
  assert.doesNotMatch(app, /personName=\{travelerName\}/);
  assert.match(app, /profileHref=\{accountSignedIn && !travelerPreview \? "\/app\/settings" : undefined\}/);
});
