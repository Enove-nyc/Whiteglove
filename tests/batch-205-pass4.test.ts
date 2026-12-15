import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PACKING_BASICS } from "../data/packing-basics";
import { contentSecurityPolicy } from "../lib/csp-policy";
import { CALL_COPY } from "../lib/trip-page-copy";
import { PACKING_COPY, WALLET_COPY, formatStamp, formatSync, formatTripRange, walletRef, walletSub, zoneName } from "../lib/trip-wallet-copy";

const src = (p: string) => readFileSync(p, "utf8");

test("wallet, bell and packing copy has the same keys in EN, ES and HE and is really translated", () => {
  const keys = Object.keys(WALLET_COPY.en).sort();
  for (const lang of ["es", "he"] as const) {
    assert.deepEqual(Object.keys(WALLET_COPY[lang]).sort(), keys, lang);
    for (const k of ["title", "subtitle", "nothing", "add", "chooseFile", "packing", "suggestPlans", "caughtUpBody", "openUpdates", "directions"] as const) assert.notEqual(WALLET_COPY[lang][k], WALLET_COPY.en[k], lang + " " + k);
    for (const kind of Object.keys(WALLET_COPY.en.kinds)) assert.ok(WALLET_COPY[lang].kinds[kind], kind);
    for (const g of Object.keys(WALLET_COPY.en.groups)) assert.ok(WALLET_COPY[lang].groups[g], g);
  }
  assert.equal(WALLET_COPY.es.groups["Flights"], "Vuelos"); // app 2.0.5 wallet.group.flights
  assert.equal(WALLET_COPY.he.groups["Flights"], "טיסות");
  assert.match(WALLET_COPY.he.docsKept, /^[\u0590-\u05FF]/, "Hebrew sentence starts with a strong RTL letter so the counts stay in place");
});

test("every packing item and category is translated into ES and HE", () => {
  for (const lang of ["es", "he"] as const) {
    for (const item of PACKING_BASICS) assert.ok(PACKING_COPY[lang].items[item.id], lang + " " + item.id);
    for (const c of new Set(PACKING_BASICS.map(x => x.category))) assert.ok(PACKING_COPY[lang].categories[c], lang + " " + c);
  }
  assert.ok(!PACKING_BASICS.some(x => /licence|hiring|hand luggage/.test(x.label)), "American spelling");
});

test("dates use Intl with the page locale", () => {
  const es = formatTripRange("2027-06-13", "2027-06-20", "es");
  const he = formatTripRange("2027-06-13", "2027-06-20", "he");
  assert.match(es, /junio/); assert.doesNotMatch(es, /June/);
  assert.match(he, /ביוני/);
  assert.match(formatStamp("2026-12-13T19:10:00Z", "es"), /dic/i);
  assert.doesNotMatch(formatStamp("2026-12-13T19:10:00Z", "he"), /Dec|AM|PM/);
  assert.match(zoneName("America/New_York", "es"), /orient/i);
  assert.equal(zoneName("America/New_York", "en"), "Eastern Time");
  const utc = formatSync("2026-12-13T19:10:00Z", "es", false);
  assert.match(utc, /hora universal/); // UTC is named in plain words, not "GMT+00:00"
  const noZone = formatSync("2026-12-13T19:10:00", "en", false); // zone-less ISO is read as UTC
  assert.equal(noZone, formatSync("2026-12-13T19:10:00Z", "en", false));
});

test("wallet rows are rebuilt in the page language from raw parts; English uses American formats", () => {
  const flight = { sub: "Sun, Jun 13 · 18:30 · El Al", ref: "ref ABC123", refKind: "ref" as const, refCode: "ABC123", when: { date: "2027-06-13", time: "18:30", tail: ["El Al"] } };
  assert.equal(walletSub(flight, "en"), "Sun, Jun 13 · 6:30 PM · El Al");
  assert.equal(walletRef(flight, "en"), flight.ref);
  assert.doesNotMatch(walletSub(flight, "es"), /Jun|Sun/);
  assert.match(walletSub(flight, "es"), /18:30 · El Al/);
  assert.match(walletRef(flight, "he"), /ABC123/);
  assert.match(walletRef(flight, "he"), /^[\u0590-\u05FF]/);
  const stay = { sub: "Jun 13 – Jun 20", ref: "", when: { date: "2027-06-13", endDate: "2027-06-20" } };
  assert.match(walletSub(stay, "he"), /ביוני/);
});

test("CSP lets the staged voice-note preview play (media-src blob:) and keeps the rest", () => {
  const csp = contentSecurityPolicy("/api/csp-report");
  const media = csp.split(";").map(d => d.trim()).find(d => d.startsWith("media-src")) ?? "";
  assert.ok(media.includes("'self'") && media.includes("blob:"), media);
  assert.doesNotMatch(media, /\*|unsafe/);
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /connect-src[^;]*wss:\/\/\*\.livekit\.cloud/);
});

test("the wallet uses our own translated file button over a hidden input, not the browser's Choose File", () => {
  const w = src("components/companion/PersonalTravelWallet.tsx");
  assert.match(w, /type="file"[^>]*className="hidden"/);
  assert.match(w, /data-testid="wallet-choose-file"/);
  assert.match(w, /wc\.addDoc/); // parity 2.0.7: the button is a single Add icon whose label is wc.addDoc
  assert.doesNotMatch(w, /file:mr-3/);
  assert.match(w, /<bdi>\{document\.name\}<\/bdi>/);
});

test("two-person call ends for the one left; calls that had 3+ stay open", () => {
  const b = src("components/companion/TripCallButton.tsx");
  assert.match(b, /RoomEvent\.ParticipantDisconnected, \(\) => \{/);
  assert.match(b, /r\.remoteParticipants\.size === 0 && peak\.current === 1/);
  assert.match(b, /peak\.current = Math\.max\(peak\.current, r\.remoteParticipants\.size\)/);
  assert.match(b, /void hangUp\("ended"\)/);
  assert.match(b, /if \(id\) await request\("end", id\)/);
  for (const lang of ["en", "es", "he"] as const) assert.ok(CALL_COPY[lang].ended.length > 3, lang);
});

test("the bell, packing checklist, trip tab and chat stamps go through the translated copy", () => {
  const app = src("components/companion/CompanionApp.tsx");
  for (const s of ["wc.openUpdates", "wc.refreshItinerary", "wc.caughtUpBody", "wc.suggestPlans", "wc.title", "wc.directions", "formatStamp(a.createdAt, tripLang)"]) assert.ok(app.includes(s), s);
  assert.doesNotMatch(app, /Suggest an activity in Trip plans|Open Updates to see changes when connected/);
  const chat = src("components/companion/TripGroupChat.tsx");
  assert.equal(chat.match(/formatStamp\(message\.at, lang\)/g)?.length, 2);
  const pack = src("components/companion/PersonalPackingChecklist.tsx");
  assert.match(pack, /wc\.packing/);
  const shell = src("components/companion/FamilyTripShell.tsx");
  assert.match(shell, /formatTripRange\(/);
  assert.match(shell, /zoneName\(item\.timeZone, lang\)/);
  const t = src("app/t/[shareId]/app/page.tsx");
  assert.match(t, /callLang=\{callLang\}/);
});
