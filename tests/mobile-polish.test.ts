/**
 * Mobile polish on top of the live parity polish (#559):
 *  1. Offline readiness advice behind a tap-to-open info button  2. the es readiness line and the en/es wallet description are short enough for one line at 390px
 *  3. the es "Mensajes" tab has room in its pill at 320px  4. no "UTC" flash on the server's first paint  5. passport form fields never clip "United States"
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import React from "react";
import OfflineReadinessCard from "@/components/companion/OfflineReadinessCard";
import LocalTime from "@/components/companion/LocalTime";
import { WALLET_COPY, formatSyncShort } from "@/lib/trip-wallet-copy";
import type { CallLang } from "@/lib/trip-page-copy";

const LANGS: CallLang[] = ["en", "es", "he"];
const src = (p: string) => readFileSync(p, "utf8");

describe("1. the offline readiness advice opens with a tap", () => {
  const card = src("components/companion/OfflineReadinessCard.tsx");
  it("has an info button with a state, a label, a 44px target and a panel it controls", () => {
    assert.match(card, /aria-expanded=\{open\} aria-controls=\{panelId\} aria-label=\{infoLabel\}/);
    assert.match(card, /inline-grid size-11/);
    assert.match(card, /<p id=\{panelId\} hidden=\{!open\}/);
    assert.match(card, /onClick=\{\(\) => setOpen\(\(v\) => !v\)\}/);
    assert.match(card, /title=\{advice\}/, "the hover tooltip stays for a mouse");
  });
  it("renders closed, with the full advice still in the page for the button to open", () => {
    for (const l of LANGS) {
      const wc = WALLET_COPY[l];
      const html = renderToStaticMarkup(React.createElement(OfflineReadinessCard, { lang: l, heading: wc.readiness, infoLabel: wc.readinessInfo, advice: wc.saveTickets, countsText: "1 / 3", syncedAt: null, syncedTemplate: wc.syncedAt, noSyncText: wc.noSync }));
      assert.match(html, /aria-expanded="false"/, l);
      assert.ok(html.includes('aria-label="' + wc.readinessInfo + '"'), l);
      assert.match(html, /<p id="[^"]+" hidden=""/, l);
      assert.ok(html.includes(wc.saveTickets), l);
    }
  });
  it("is mounted in the wallet in place of the old card, and says it in en, es and he", () => {
    assert.match(src("components/companion/CompanionApp.tsx"), /<OfflineReadinessCard lang=\{tripLang\}[\s\S]{0,400}advice=\{wc\.saveTickets\}/);
    assert.match(WALLET_COPY.he.readinessInfo, /[\u0590-\u05FF]/);
    assert.match(WALLET_COPY.es.readinessInfo, /sin conexión/);
    assert.equal(WALLET_COPY.en.readinessInfo, "About offline readiness");
    assert.match(src("components/icons/Icon.tsx"), /\| "info"/);
  });
});

describe("2. short enough for one line at 390px", () => {
  it("the wallet description is a short sentence pair in en and es", () => {
    assert.equal(WALLET_COPY.en.descAccount, "Private. Saved here and in your account.");
    assert.equal(WALLET_COPY.es.descAccount, "Privado. Guardado aquí y en su cuenta.");
    for (const l of ["en", "es"] as const) for (const d of [WALLET_COPY[l].descAccount, WALLET_COPY[l].descDevice]) assert.ok(d.length <= 42, l + ": " + d);
  });
  it("the Spanish readiness line is short", () => {
    assert.equal(WALLET_COPY.es.docsKept, "{kept} de {total} guardados");
    assert.ok((WALLET_COPY.es.docsKept + " · " + WALLET_COPY.es.syncedAt).length <= 52);
  });
});

describe("3. the Spanish Mensajes tab has room at 320px", () => {
  it("both tab bars shrink the label and widen the padding below 360px", () => {
    const shell = src("components/companion/FamilyTripShell.tsx");
    assert.match(shell, /max-\[359px\]:gap-0\.5/);
    assert.match(shell, /px-1 py-2 text-xs max-\[359px\]:px-2 /);
    // The label sits in its own span: the site's unlayered `button { font-size: inherit }` rule beats a text size set on the button itself.
    assert.match(shell, /<span className="max-\[379px\]:text-\[13px\] max-\[339px\]:text-xs">\{name\}<\/span>/);
    const app = src("components/companion/CompanionApp.tsx");
    assert.match(app, /@media \(max-width: 359px\) \{ \.wg-tab \{ padding-inline: 7px !important; \} \.wg-tab-label \{ font-size: 11px !important; \} \}/);
    assert.match(app, /className="wg-tab"/); assert.match(app, /className="wg-tab-label"/);
  });
});

describe("4. no UTC label on the server's first paint", () => {
  it("the short placeholder has no zone label", () => {
    for (const l of LANGS) assert.doesNotMatch(formatSyncShort("2026-12-14T22:42:00Z", l, false), /UTC|GMT|אוניברסלי|universal/i, l);
  });
  it("the server render is hidden from the eye and from screen readers", () => {
    for (const l of LANGS) for (const short of [true, false]) {
      const html = renderToStaticMarkup(React.createElement(LocalTime, { iso: "2026-12-14T22:42:00Z", lang: l, template: WALLET_COPY[l].syncedAt, short }));
      assert.match(html, /aria-hidden="true"/); assert.match(html, /visibility:hidden/);
      assert.doesNotMatch(html, /UTC|hora universal|שעון אוניברסלי/);
    }
  });
});

describe("5. every passport form field shrinks and has narrow-screen padding", () => {
  const fr = src("components/FlightReview.tsx");
  it("Input, CountryInput and Select use min-w-0 and 10px side padding on phones", () => {
    for (const name of ["Input", "CountryInput", "Select"]) {
      const line = fr.split("\n").find((l) => l.startsWith("function " + name + "("))!;
      assert.match(line, /<label className="min-w-0 /, name);
      assert.match(line, /w-full min-w-0 border [^"]* px-\[10px\] py-3 [^"]* sm:px-4/, name);
    }
  });
});
