import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { localizeNote, localizeTitle, localizeWalk, WALLET_COPY, formatArriveNote, formatClock, formatClockAt, formatHeaderRange, formatStamp, formatTripRange, walletSub } from "../lib/trip-wallet-copy";
import { localDay } from "../lib/trip-page-copy";

test("same-month ranges in EN, ES and HE", () => {
  assert.equal(formatTripRange("2027-06-13", "2027-06-20", "en"), "June 13 – 20, 2027");
  assert.equal(formatTripRange("2027-06-13", "2027-06-20", "es"), "13 – 20 de junio de 2027");
  assert.equal(formatTripRange("2027-06-13", "2027-06-20", "he"), "13 – 20 ביוני 2027");
});

test("cross-month ranges name both months in EN, ES and HE", () => {
  assert.equal(formatTripRange("2027-06-28", "2027-07-03", "en"), "June 28 – July 3, 2027");
  assert.equal(formatTripRange("2027-06-28", "2027-07-03", "es"), "28 de junio – 3 de julio de 2027");
  assert.equal(formatTripRange("2027-06-28", "2027-07-03", "he"), "28 ביוני – 3 ביולי 2027");
});

test("cross-year ranges name both years in EN, ES and HE", () => {
  assert.equal(formatTripRange("2026-12-28", "2027-01-03", "en"), "December 28, 2026 – January 3, 2027");
  assert.equal(formatTripRange("2026-12-28", "2027-01-03", "es"), "28 de diciembre de 2026 – 3 de enero de 2027");
  assert.equal(formatTripRange("2026-12-28", "2027-01-03", "he"), "28 בדצמבר 2026 – 3 בינואר 2027");
});

test("the header uses the same range helper, and bad dates give an empty string", () => {
  for (const lang of ["en", "es", "he"] as const) assert.equal(formatHeaderRange("2027-06-28", "2027-07-03", lang), formatTripRange("2027-06-28", "2027-07-03", lang));
  assert.equal(formatTripRange(undefined, "2027-06-20", "en"), "");
  assert.equal(formatTripRange("nope", "2027-06-20", "es"), "");
});

test("English dates read like Sunday, June 13; Spanish and Hebrew keep their own order", () => {
  const day = { date: "2027-06-13", dow: "Sun", name: "Sunday 13 June" };
  assert.equal(localDay(day, "en").name, "Sunday, June 13");
  assert.match(localDay(day, "es").name, /domingo, 13 de junio/);
  assert.match(localDay(day, "he").name, /יום ראשון, 13 ביוני/);
  assert.equal(localDay({ dow: "Sun", name: "Sunday 13 June" }, "en").name, "Sunday 13 June");
});

test("English times use the 12-hour clock; Spanish and Hebrew keep 24-hour", () => {
  assert.equal(formatClock("18:30", "en"), "6:30 PM");
  assert.equal(formatClock("08:05", "en"), "8:05 AM");
  assert.equal(formatClock("00:15", "en"), "12:15 AM");
  assert.equal(formatClock("12:00", "en"), "12:00 PM");
  assert.equal(formatClock("18:30", "es"), "18:30");
  assert.equal(formatClock("18:30", "he"), "18:30");
  assert.equal(formatClock("", "en"), "");
  assert.equal(formatClock("Anytime", "en"), "Anytime");
  assert.equal(formatArriveNote("Lands 08:55", "en"), "Lands 8:55 AM");
  assert.equal(formatArriveNote("Lands 08:55 next day", "en"), "Lands 8:55 AM next day");
  assert.equal(formatArriveNote("Lands 08:55", "he"), "נוחתת 08:55");
  assert.match(formatClockAt("2026-12-13T23:30:00", "en"), /11:30 PM/);
  assert.match(formatStamp("2026-12-13T14:10:00", "en"), /2:10 PM/);
  assert.doesNotMatch(formatStamp("2026-12-13T14:10:00", "en"), /14:10/);
});

test("wallet rows in English use American dates and 12-hour times", () => {
  const flight = { sub: "Sun, Jun 13 · 18:30 · El Al", when: { date: "2027-06-13", time: "18:30", tail: ["El Al"] } };
  assert.equal(walletSub(flight, "en"), "Sun, Jun 13 · 6:30 PM · El Al");
  assert.match(walletSub(flight, "es"), /18:30/);
  const stay = { sub: "", when: { date: "2027-06-28", endDate: "2027-07-03" } };
  assert.equal(walletSub(stay, "en"), "Jun 28 – Jul 3");
  assert.equal(walletSub(stay, "es"), "28 jun – 3 jul");
  assert.equal(walletSub({ sub: "kept" }, "en"), "kept");
});

test("the trip card under the header no longer repeats the trip name", () => {
  const shell = readFileSync("components/companion/FamilyTripShell.tsx", "utf8");
  assert.doesNotMatch(shell, /<h2 className="font-serif text-2xl/);
  assert.match(shell, /formatTripRange\(days\[0\]\?\.date, days\[days\.length - 1\]\?\.date, lang\)/);
});

test("Hebrew ranges keep the ב prefix when they cross a month or a year, including wallet short ranges", () => {
  assert.equal(formatTripRange("2027-06-28", "2027-07-05", "he"), "28 ביוני – 5 ביולי 2027");
  assert.equal(formatTripRange("2026-12-28", "2027-01-03", "he"), "28 בדצמבר 2026 – 3 בינואר 2027");
  assert.equal(formatTripRange("2027-06-13", "2027-06-20", "he"), "13 – 20 ביוני 2027");
  assert.equal(formatHeaderRange("2027-06-28", "2027-07-05", "he"), "28 ביוני – 5 ביולי 2027");
  const stay = { sub: "", when: { date: "2026-12-28", endDate: "2027-01-03" } };
  assert.match(walletSub(stay, "he"), /ב/);
  assert.doesNotMatch(walletSub(stay, "he"), / \d+ דצמ| \d ינו/);
});

test("the flight note Lands and the other flight and activity labels are translated in ES and HE", () => {
  assert.equal(formatArriveNote("Lands 08:55", "en"), "Lands 8:55 AM");
  assert.equal(formatArriveNote("Lands 08:55", "es"), "Aterriza 08:55");
  assert.equal(formatArriveNote("Lands 08:55 next day", "es"), "Aterriza 08:55 al día siguiente");
  assert.equal(formatArriveNote("Lands 08:55", "he"), "נוחתת 08:55");
  assert.equal(formatArriveNote("Lands 08:55 next day", "he"), "נוחתת 08:55 למחרת");
  assert.equal(formatArriveNote("Something else", "es"), "Something else");
  const want: Record<string, Record<string, string>> = {
    es: { when: "Cuándo", where: "Dónde", onFoot: "A pie", confirmation: "Confirmación", askAbout: "Preguntar sobre esto", openItinerary: "Abrir el itinerario", call: "Llamar", directions: "Indicaciones" },
    he: { when: "מתי", where: "איפה", onFoot: "ברגל", confirmation: "אישור ההזמנה", askAbout: "לשאול על זה", openItinerary: "פתיחת המסלול", call: "התקשרות", directions: "הוראות הגעה" },
  };
  for (const lang of ["es", "he"] as const) for (const [k, v] of Object.entries(want[lang])) assert.equal((WALLET_COPY[lang] as unknown as Record<string, string>)[k], v, lang + " " + k);
  assert.equal(WALLET_COPY.es.kindsOfStop.travel, "Viaje");
  assert.equal(WALLET_COPY.he.kindsOfStop.meal, "אוכל");
});

test("titles, notes and walking lines the site writes itself are translated; typed text is left alone", () => {
  assert.equal(localizeTitle("Land at FCO", "es"), "Aterrizaje en FCO");
  assert.equal(localizeTitle("Land at FCO", "he"), "נחיתה ב\u2068FCO\u2069");
  assert.equal(localizeTitle("Check in · Hotel Roma", "es"), "Entrada · Hotel Roma");
  assert.equal(localizeTitle("Check in · Where you are staying", "he"), "צ׳ק־אין · איפה שוהים");
  assert.equal(localizeTitle("An open day", "es"), "Día libre");
  assert.equal(localizeTitle("Land at FCO", "en"), "Land at FCO");
  assert.equal(localizeTitle("Dinner at Mario's", "es"), "Dinner at Mario's");
  assert.equal(localizeNote("Reference ABC123.", "es"), "Referencia ABC123.");
  assert.equal(localizeNote("Reference ABC123.", "he"), "אסמכתה ⁨ABC123⁩.");
  assert.equal(localizeNote("Bring water.", "he"), "Bring water.");
  assert.equal(localizeWalk("≈8 min from the last stop", "es"), "≈8 min desde la última parada");
  assert.equal(localizeWalk("8 min from the last stop", "he"), "⁨8⁩ דק׳ מהעצירה הקודמת");
});

test("the activity screen and its actions use the translated labels on the family trip page", () => {
  const app = readFileSync("components/companion/CompanionApp.tsx", "utf8");
  for (const s of [".when : \"When\"", ".where : \"Where\"", ".onFoot : \"On foot\"", ".askAbout : \"Ask about this\"", "{wc.openItinerary}</button>"]) assert.ok(app.includes(s), s);
  assert.doesNotMatch(app, /Open itinerary<\/button>/);
});
