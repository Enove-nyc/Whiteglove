/**
 * Polish on top of the live parity release (#558):
 *  1. short Hebrew profile tab label  2. less helper text  3. a short "Connection lost" grace before a two-person call ends
 *  4. passport and birth date fields that are not cut off at 200% text  5. the selected tab is a rounded pill inset in the bar
 *  6. a compact speaker toggle for call sounds  7. the wallet banner no longer repeats "My travel documents"  8. one short offline-readiness line
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { CALL_COPY, CHAT_COPY, SHELL_COPY, type CallLang } from "@/lib/trip-page-copy";
import { WALLET_COPY, formatSync, formatSyncShort } from "@/lib/trip-wallet-copy";
import { PEER_LEFT_GRACE_MS, PEER_LOST_GRACE_MS, peerGoneGraceMs } from "@/components/companion/TripCallButton";

const LANGS: CallLang[] = ["en", "es", "he"];
const src = (p: string) => readFileSync(p, "utf8");
const HEB = /[\u0590-\u05FF]/;

describe("1. tab labels fit on one line", () => {
  it("Hebrew says פרופיל and Spanish Perfil; every label is short", () => {
    assert.equal(SHELL_COPY.he.tabs.profile, "פרופיל");
    assert.equal(SHELL_COPY.es.tabs.profile, "Perfil");
    for (const l of LANGS) for (const label of Object.values(SHELL_COPY[l].tabs)) assert.ok(label.length <= 10, l + " " + label);
  });
});

describe("2. helper text is cut to a minimum", () => {
  it("the caption beside Voice call is gone, and nothing renders for an empty one", () => {
    for (const l of LANGS) assert.equal(CALL_COPY[l].ready, "");
    assert.match(src("components/companion/TripCallButton.tsx"), /<p role="status" dir="auto" className="min-w-0 flex-1[^"]*">/);
  });
  it("the chat explainer is one short line; the full privacy sentence stays as its tooltip", () => {
    for (const l of LANGS) {
      assert.ok(CHAT_COPY[l].introFamily.length <= 60, l);
      assert.ok(CHAT_COPY[l].introFamilyFull.length > CHAT_COPY[l].introFamily.length);
    }
    assert.match(CHAT_COPY.en.introFamilyFull, /identified by your signed-in account/);
    assert.match(CHAT_COPY.he.introFamily, HEB);
    assert.match(src("components/companion/TripGroupChat.tsx"), /title=\{family \? ct\.introFamilyFull : undefined\}/);
  });
  it("the personal wallet description is one short sentence pair in every language", () => {
    for (const l of LANGS) { assert.ok(WALLET_COPY[l].descAccount.length <= 75, l); assert.ok(WALLET_COPY[l].descDevice.length <= 60, l); }
    assert.match(WALLET_COPY.he.descAccount, HEB);
  });
});

describe("3. the other side drops from a two-person call", () => {
  const b = src("components/companion/TripCallButton.tsx");
  it("waits 1.5 s, or 15 s when their connection was reported lost first", () => {
    assert.equal(PEER_LEFT_GRACE_MS, 1500); assert.equal(PEER_LOST_GRACE_MS, 15_000);
    assert.equal(peerGoneGraceMs(false), 1500); assert.equal(peerGoneGraceMs(true), 15_000);
  });
  it("shows the app's wording during the grace in en, es and he", () => {
    assert.equal(CALL_COPY.en.reconnecting, "Connection lost. Reconnecting…");
    assert.equal(CALL_COPY.es.reconnecting, "Se perdió la conexión. Reconectando…");
    assert.equal(CALL_COPY.he.reconnecting, "החיבור אבד. מתחברים מחדש…");
    assert.match(b, /\{peerLost \? c\.reconnecting : others > 0 \? c\.active : c\.ringing\}/);
  });
  it("ends the call (with the end tone) only after the grace, and only if they did not come back", () => {
    assert.match(b, /ParticipantDisconnected, \(\) => \{[\s\S]{0,420}setPeerLost\(true\);[\s\S]{0,120}goneTimer\.current = setTimeout\([\s\S]{0,260}void hangUp\("ended"\)[\s\S]{0,120}peerGoneGraceMs\(lostRef\.current\)/);
    assert.match(b, /r\.remoteParticipants\.size === 0\) void hangUp\("ended"\)/);
    assert.match(b, /ParticipantConnected, \(\) => \{ clearGone\(\); lostRef\.current = false; setPeerLost\(false\); count\(\); \}/);
    assert.match(b, /async function hangUp[\s\S]{0,160}clearGone\(\); setPeerLost\(false\);[\s\S]{0,80}S\(\)\.stopRingback\(\); S\(\)\.end\(\)/);
    assert.match(b, /peak\.current !== 1/, "a call that ever had three people stays open");
  });
});

describe("4. date fields are not cut off at 200% text", () => {
  const f = src("components/FlightReview.tsx");
  it("the date input and its box use the narrow-screen padding and can shrink", () => {
    assert.match(f, /function DateInput[\s\S]{0,400}min-w-0 text-xs/);
    assert.match(f, /data-date=\{field\}[\s\S]{0,500}px-\[10px\] py-3[\s\S]{0,140}tabular-nums sm:px-4/);
    assert.match(f, /<fieldset key=\{index\} className="grid min-w-0 gap-5 rounded border border-\[var\(--gold-light\)\] p-\[10px\] sm:col-span-2 sm:grid-cols-2 sm:p-4">/);
  });
});

describe("5. the selected tab is a rounded pill inset in the bar", () => {
  it("traveler tab bar: 7px inside, radius 22, no shadow on the pill, a rounded tap highlight", () => {
    const t = src("components/companion/FamilyTripShell.tsx");
    assert.match(t, /rounded-\[28px\][^"]*p-\[7px\]/);
    assert.match(t, /overflow-hidden rounded-\[22px\] px-1 py-2 text-xs max-\[359px\]:px-2 \[-webkit-tap-highlight-color:transparent\]/);
    assert.match(t, /selected \? "bg-\[#C6A15B\] font-bold text-\[#292524\]"/);
    assert.doesNotMatch(t, /selected \? "[^"]*shadow/);
  });
  it("the companion's own bar: a 22px pill 7px inside, no shadow", () => {
    const c = src("components/companion/CompanionApp.tsx");
    const i = c.indexOf('aria-label="Trip navigation"'); const nav = c.slice(i, i + 4200);
    assert.match(nav, /padding: 7,/);
    assert.match(nav, /top: 7,\s+bottom: 7,\s+left: `calc\(7px \+ \$\{idx\} \* \(100% - 14px\)/);
    assert.match(nav, /borderRadius: 22, \/\/ app 2\.0\.11/);
    const pill = nav.slice(nav.indexOf("<span\n            aria-hidden"), nav.indexOf("/>\n        );"));
    assert.doesNotMatch(pill, /boxShadow/);
    assert.match(nav, /WebkitTapHighlightColor: "transparent", borderRadius: 22, overflow: "hidden"/);
  });
});

describe("6. the Call sounds toggle is a compact speaker button", () => {
  const b = src("components/companion/TripCallButton.tsx");
  it("is an icon button with aria-pressed and a label and tooltip in en, es and he", () => {
    assert.match(b, /<button type="button" aria-pressed=\{soundsOn\} data-testid="web-call-sounds"[^\n]*aria-label=\{c\.sounds\} title=\{c\.sounds\}/);
    assert.match(b, /<Icon name=\{soundsOn \? "volume" : "volume-off"\}/);
    assert.doesNotMatch(b, /role="switch"/);
    assert.equal(CALL_COPY.he.sounds, "צלילי שיחה");
    assert.equal(new Set(LANGS.map((l) => CALL_COPY[l].sounds)).size, 3);
  });
  it("sits next to Voice call (not on its own row) and stays in the call bar during a call", () => {
    assert.match(b, /<\/button>\}\s+\{soundsToggle\}\s+<p role="status"/);
    assert.equal((b.match(/\{soundsToggle\}/g) ?? []).length, 2);
    assert.doesNotMatch(b, /text-\[13px\] font-semibold text-\[#15204A\]">\s*<span aria-hidden/);
  });
  it("the two icons exist", () => {
    const i = src("components/icons/Icon.tsx");
    assert.match(i, /\| "volume"\s+\| "volume-off"/);
    assert.match(i, /volume: \(/); assert.match(i, /"volume-off": \(/);
  });
});

describe("7. the wallet does not say the same thing twice", () => {
  it("the trip banner is Trip documents and never repeats My travel documents", () => {
    assert.deepEqual(LANGS.map((l) => WALLET_COPY[l].title), ["Trip documents", "Documentos del viaje", "מסמכי הטיול"]);
    for (const l of LANGS) assert.notEqual(WALLET_COPY[l].title, WALLET_COPY[l].personal);
    assert.equal(WALLET_COPY.en.personal, "My travel documents");
    const c = src("components/companion/CompanionApp.tsx");
    assert.match(c, /<h2 className="text-lg font-bold">\{wc\.title\}<\/h2><p className="mt-1 text-sm text-white\/85">\{wc\.subtitle\}<\/p>/, "the trip documents section is still there");
  });
});

describe("8. offline readiness is one short line with a short time", () => {
  it("shows '2 of 3 saved offline · Synced 5:12 PM' in one paragraph, with the long advice as a tooltip", () => {
    const c = src("components/companion/CompanionApp.tsx");
    assert.match(c, /<OfflineReadinessCard lang=\{tripLang\}[\s\S]{0,400}syncedTemplate=\{wc\.syncedAt\}/);
    assert.match(src("components/companion/OfflineReadinessCard.tsx"), /data-testid="wallet-readiness" title=\{advice\}[\s\S]{0,1800}template=\{syncedTemplate\} short \/>/);
    assert.doesNotMatch(c, /<p dir="auto" className="mt-1 text-sm leading-6 text-stone-600">\{wc\.saveTickets\}<\/p>/);
    assert.equal(WALLET_COPY.en.syncedAt, "Synced {time}"); assert.equal(WALLET_COPY.en.docsKept, "{kept} of {total} saved offline"); assert.equal(WALLET_COPY.es.docsKept, "{kept} de {total} guardados");
    for (const l of LANGS) assert.ok((WALLET_COPY[l].docsKept + WALLET_COPY[l].syncedAt).length <= 62, l);
  });
  it("the short time has no zone name: today is just the time", () => {
    const iso = "2026-12-14T22:42:00Z"; const d = new Date(iso);
    const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).format(d);
    assert.equal(formatSyncShort(iso, "en", true, new Date(d.getTime() + 60_000)), clock);
    assert.doesNotMatch(formatSyncShort(iso, "en", true, new Date(d.getTime() + 86_400_000 * 3)), /Eastern|Time|UTC/);
    assert.match(formatSyncShort(iso, "en", true, new Date(d.getTime() + 86_400_000 * 3)), /^Dec 1[45], \d{1,2}:42 (AM|PM)$|^Dec 1[45], .*:42/);
    for (const l of LANGS) {
      const out = formatSyncShort(iso, l, true, new Date(d.getTime() + 86_400_000 * 3));
      assert.ok(out.length > 0 && out.length <= 20, l + " " + out);
      assert.doesNotMatch(out, /Eastern|oriental|החוף|UTC/);
    }
    assert.doesNotMatch(formatSyncShort(iso, "en", false), /UTC|Eastern|Time/, "the server's first paint carries no zone label (LocalTime keeps it invisible)");
    assert.match(formatSync(iso, "en", true), /Time$/, "the long format with the zone is unchanged elsewhere");
  });
});
