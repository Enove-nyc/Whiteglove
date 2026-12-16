/**
 * 2.1.0 quick add: the plain on-phone reader (the last fallback, and the pre-fill for the form).
 * Reads a day ("Monday", "tomorrow", "lunes", "mañana", "יום שני", "מחר", "Dec 18", "18/12") and a time
 * ("6pm", "18:00", "6-8pm", "a las 6 de la tarde", "ב-18:00 בערב") in English, Spanish and Hebrew.
 * Days are resolved inside the trip: a weekday is the first such day from today (or the trip's first day) on;
 * a day outside the trip is left empty (outsideTrip: true) so the traveler picks one. Pure: no clock, no I/O.
 */
export type QuickKind = "sight" | "meal" | "travel" | "rest";
export const QUICK_KINDS: readonly QuickKind[] = ["sight", "meal", "travel", "rest"];
export type QuickDraft = { title: string; kind: QuickKind; date: string | null; start: string | null; end: string | null; placeQuery: string; notes: string };
export type QuickLang = "en" | "es" | "he";
export type ParseCtx = {
  /** First and last trip day, YYYY-MM-DD (the trip's own calendar). */
  start: string; end: string;
  /** Today in the trip's zone, YYYY-MM-DD. */
  today: string;
  timeZone: string;
  lang: QuickLang;
};
export type LocalParse = { draft: QuickDraft; outsideTrip: boolean; found: { date: boolean; time: boolean } };

const DAY_MS = 86_400_000;
const toDate = (iso: string) => new Date(iso + "T12:00:00Z");
const iso = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (isoDate: string, n: number) => iso(new Date(toDate(isoDate).getTime() + n * DAY_MS));
const weekday = (isoDate: string) => toDate(isoDate).getUTCDay();
export const inRange = (d: string, ctx: Pick<ParseCtx, "start" | "end">) => d >= ctx.start && d <= ctx.end;
const pad = (n: number) => String(n).padStart(2, "0");
const clock = (h: number, m: number) => pad(h) + ":" + pad(m);
const norm = (s: string) => s.normalize("NFC");

/** Weekday words → 0 (Sunday) … 6. Hebrew needs "יום" (or a ב/ל prefix on "יום"), except שבת. */
const WEEKDAYS: [RegExp, number][] = [
  [/\b(sunday|sun)\b|\bdomingo\b/i, 0],
  [/\b(monday|mon)\b|\blunes\b/i, 1],
  [/\b(tuesday|tues|tue)\b|\bmartes\b/i, 2],
  [/\b(wednesday|wed)\b|\bmi[eé]rcoles\b/i, 3],
  [/\b(thursday|thurs|thur|thu)\b|\bjueves\b/i, 4],
  [/\b(friday|fri)\b|\bviernes\b/i, 5],
  [/\b(saturday|sat)\b|\bs[aá]bado\b/i, 6],
];
const HE_WEEKDAYS: [string, number][] = [["ראשון", 0], ["שני", 1], ["שלישי", 2], ["רביעי", 3], ["חמישי", 4], ["שישי", 5]];
const HE_PREFIX = "(?:^|\\s)[ובל]?";

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  "ינואר": 1, "פברואר": 2, "מרץ": 3, "מרס": 3, "אפריל": 4, "מאי": 5, "יוני": 6, "יולי": 7, "אוגוסט": 8, "ספטמבר": 9, "אוקטובר": 10, "נובמבר": 11, "דצמבר": 12,
};

type Span = { from: number; to: number };
type Hit<T> = { value: T; span: Span };

function firstWeekdayFrom(base: string, wd: number): string {
  for (let i = 0; i < 7; i++) { const d = addDays(base, i); if (weekday(d) === wd) return d; }
  return base;
}
/** Where "Monday" counts from: today during the trip, else the trip's first day. */
const baseDay = (ctx: ParseCtx) => (ctx.today > ctx.start && ctx.today <= ctx.end ? ctx.today : ctx.start);
/** The year that puts month/day inside (or nearest to) the trip. */
function yearFor(month: number, day: number, ctx: ParseCtx): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const years = [Number(ctx.start.slice(0, 4)), Number(ctx.end.slice(0, 4))];
  for (const y of years) {
    const d = y + "-" + pad(month) + "-" + pad(day);
    if (iso(toDate(d)) === d && inRange(d, ctx)) return d;
  }
  const d = years[0] + "-" + pad(month) + "-" + pad(day);
  return iso(toDate(d)) === d ? d : null;
}

function findDate(text: string, ctx: ParseCtx): Hit<string> | null {
  const t = text;
  const rel: [RegExp, number][] = [
    [/\bday after tomorrow\b|\bpasado\s+ma[nñ]ana\b|מחרתיים/i, 2],
    [/\btomorrow\b|(?:^|\s)[ול]?מחר(?=\s|$|[.,!?])/i, 1],
    [/\btoday\b|\btonight\b|\bhoy\b|\besta\s+noche\b|(?:^|\s)[ול]?היום(?=\s|$|[.,!?])|(?:^|\s)הערב(?=\s|$|[.,!?])/i, 0],
  ];
  for (const [re, n] of rel) {
    const m = re.exec(t);
    if (m) return { value: addDays(ctx.today, n), span: { from: m.index, to: m.index + m[0].length } };
  }
  // Spanish "mañana" is tomorrow, except "por/de la mañana" (in the morning). No lookbehind (older Hermes).
  const manana = /\bma[nñ]ana\b/gi;
  for (let m = manana.exec(t); m; m = manana.exec(t)) {
    if (/(?:\bla|\bpor|\bde)\s+$/i.test(t.slice(0, m.index))) continue;
    return { value: addDays(ctx.today, 1), span: { from: m.index, to: m.index + m[0].length } };
  }
  // Month name + day, either order: "Dec 18", "18 December", "18 de diciembre", "18 בדצמבר".
  const md = /\b([A-Za-zñáéíóú]{3,10})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i.exec(t);
  if (md && MONTHS[md[1].toLowerCase()]) { const d = yearFor(MONTHS[md[1].toLowerCase()], Number(md[2]), ctx); if (d) return { value: d, span: { from: md.index, to: md.index + md[0].length } }; }
  const dm = /(?:^|\s)(\d{1,2})(?:st|nd|rd|th)?\s+(?:de\s+)?(?:ב|ל)?([A-Za-zñáéíóú\u0590-\u05FF]{3,10})/i.exec(t);
  if (dm && MONTHS[dm[2].toLowerCase()]) { const d = yearFor(MONTHS[dm[2].toLowerCase()], Number(dm[1]), ctx); if (d) return { value: d, span: { from: dm.index, to: dm.index + dm[0].length } }; }
  // Numbers: 18/12 (es, he: day first) or 12/18 (en: month first). Not a time (no colon).
  const num = /(?:^|\s)(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?(?=\s|$|[,.!?])/.exec(t);
  if (num) {
    const a = Number(num[1]), b = Number(num[2]);
    const [mo, da] = ctx.lang === "en" ? [a, b] : [b, a];
    const d = yearFor(mo, da, ctx) ?? yearFor(da, mo, ctx);
    if (d) return { value: d, span: { from: num.index, to: num.index + num[0].length } };
  }
  for (const [re, wd] of WEEKDAYS) {
    const m = re.exec(t);
    if (m) return { value: firstWeekdayFrom(baseDay(ctx), wd), span: { from: m.index, to: m.index + m[0].length } };
  }
  for (const [word, wd] of HE_WEEKDAYS) {
    const m = new RegExp(HE_PREFIX + "יום\\s+" + word + "(?=\\s|$|[.,!?])").exec(t);
    if (m) return { value: firstWeekdayFrom(baseDay(ctx), wd), span: { from: m.index, to: m.index + m[0].length } };
  }
  const shabbat = new RegExp(HE_PREFIX + "(?:יום\\s+)?שבת(?=\\s|$|[.,!?])").exec(t);
  if (shabbat) return { value: firstWeekdayFrom(baseDay(ctx), 6), span: { from: shabbat.index, to: shabbat.index + shabbat[0].length } };
  return null;
}

type Meridiem = "am" | "pm" | null;
function meridiemHint(text: string): Meridiem {
  if (/\b(pm|p\.m\.)\b|\bevening\b|\btonight\b|\bafternoon\b|\bde la (tarde|noche)\b|\besta noche\b|בערב|הערב|אחה["״]?צ|אחר הצהריים|בלילה/i.test(text)) return "pm";
  if (/\b(am|a\.m\.)\b|\bmorning\b|\bde la ma[nñ]ana\b|\bpor la ma[nñ]ana\b|בבוקר/i.test(text)) return "am";
  return null;
}
function to24(h: number, m: number, mer: Meridiem, guessPm: boolean): string | null {
  if (h > 23 || m > 59) return null;
  if (mer === "pm" && h < 12) h += 12;
  else if (mer === "am" && h === 12) h = 0;
  else if (!mer && guessPm && h >= 1 && h <= 7) h += 12; // "dinner at 7", "Colosseum 6": an afternoon or evening
  return clock(h, m);
}
const MER = "(a\\.?m\\.?|p\\.?m\\.?)";

function findTimes(text: string): { start: string | null; end: string | null; spans: Span[] } {
  const spans: Span[] = [];
  const hint = meridiemHint(text);
  if (/\bnoon\b|\bmediod[ií]a\b|בצהריים/i.test(text)) {
    const m = /(?:\bat\s+|\ba\s+|\bal\s+)?(?:\bnoon\b|\bmediod[ií]a\b)|(?:ב)?בצהריים/i.exec(text) ?? /\bnoon\b|\bmediod[ií]a\b|בצהריים/i.exec(text)!;
    return { start: "12:00", end: null, spans: [{ from: m.index, to: m.index + m[0].length }] };
  }
  // A range: "6-8pm", "6pm to 8pm", "18:00–20:00", "de 6 a 8", "מ-18:00 עד 20:00".
  const range = new RegExp("(?:\\bfrom\\s+|\\bde\\s+(?:las\\s+)?|מ-?)?(\\d{1,2})(?::(\\d{2}))?\\s*" + MER + "?\\s*(?:-|–|—|\\bto\\b|\\ba\\b|\\buntil\\b|\\bhasta\\b|עד)\\s*(?:las\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*" + MER + "?", "i").exec(text);
  // Groups: 1 start hour, 2 start minutes, 3 start am/pm, 4 end hour, 5 end minutes, 6 end am/pm.
  if (range && (range[2] || range[3] || range[5] || range[6] || hint)) {
    const endMer = (range[6]?.[0]?.toLowerCase() === "p" ? "pm" : range[6] ? "am" : null) ?? hint;
    const startMer = (range[3]?.[0]?.toLowerCase() === "p" ? "pm" : range[3] ? "am" : null) ?? endMer;
    const s = to24(Number(range[1]), Number(range[2] ?? 0), startMer, true);
    let e = to24(Number(range[4]), Number(range[5] ?? 0), endMer, true);
    // "10 to 12 in the morning": a 12 with no am/pm of its own ends at noon, not midnight.
    if (s && e && e <= s && Number(range[4]) === 12 && !range[6]) e = "12:" + String(Number(range[5] ?? 0)).padStart(2, "0");
    if (s && e) { spans.push({ from: range.index, to: range.index + range[0].length }); return { start: s, end: e > s ? e : null, spans }; }
  }
  const withMer = new RegExp("(?:\\bat\\s+|\\ba\\s+las\\s+|\\ba\\s+la\\s+|בשעה\\s+|ב-?)?(\\d{1,2})(?::(\\d{2}))?\\s*" + MER + "(?![a-z])", "i").exec(text);
  if (withMer) {
    const mer = withMer[3][0].toLowerCase() === "p" ? "pm" : "am";
    const s = to24(Number(withMer[1]), Number(withMer[2] ?? 0), mer, false);
    if (s) return { start: s, end: null, spans: [{ from: withMer.index, to: withMer.index + withMer[0].length }] };
  }
  const colon = /(?:\bat\s+|\ba\s+las\s+|בשעה\s+|ב-?)?(\d{1,2}):(\d{2})(?!\d)/i.exec(text);
  if (colon) {
    const s = to24(Number(colon[1]), Number(colon[2]), Number(colon[1]) <= 12 ? hint : null, false);
    if (s) return { start: s, end: null, spans: [{ from: colon.index, to: colon.index + colon[0].length }] };
  }
  const bare = /(?:\bat\s+|\ba\s+las?\s+|בשעה\s+|ב-)(\d{1,2})(?![\d:/.])/i.exec(text);
  if (bare) {
    const s = to24(Number(bare[1]), 0, hint, true);
    if (s) return { start: s, end: null, spans: [{ from: bare.index, to: bare.index + bare[0].length }] };
  }
  return { start: null, end: null, spans };
}

const KIND_WORDS: [QuickKind, RegExp][] = [
  ["meal", /\b(dinner|lunch|breakfast|brunch|restaurant|caf[eé]|coffee|meal|supper|cena|almuerzo|comida|desayuno|restaurante)\b|ארוחת|ארוחה|מסעדה|בית קפה|קפה/i],
  ["travel", /\b(train|flight|fly|taxi|bus|ferry|transfer|airport|metro|car rental|tren|vuelo|autob[uú]s|aeropuerto|traslado)\b|רכבת|טיסה|מונית|אוטובוס|שדה התעופה|העברה|מעבורת/i],
  ["rest", /\b(hotel|spa|check[- ]?in|rest|nap|hostel|descanso|siesta)\b|מלון|ספא|מנוחה|צ'ק אין|צ׳ק אין/i],
];
export function guessKind(text: string): QuickKind {
  for (const [k, re] of KIND_WORDS) if (re.test(text)) return k;
  return "sight";
}

const LEAD = /^\s*(?:please\s+)?(?:add|put|schedule|book|agrega(?:r)?|a[nñ]ade|a[nñ]adir|pon(?:er)?|הוסף|הוסיפו|תוסיף|תוסיפי|להוסיף|תכניס|להכניס)\s*:?\s*/i;
// Filler words left dangling at either end once the day and time are cut out ("dinner at", "on", "el").
// Words inside the title stay: "Dinner at Le Train Bleu".
const FILLER_WORDS = /(?:at|on|for|the|el|la|los|las|a|para|en|el día|ב|ביום|בשעה|ל|של)/.source;
const FILLER_START = new RegExp("^" + FILLER_WORDS + "(?=\\s|$)", "i");
const FILLER_END = new RegExp("(?:^|\\s)" + FILLER_WORDS + "$", "i");

export function cleanTitle(text: string, spans: Span[]): string {
  let s = norm(text);
  for (const sp of [...spans].sort((a, b) => b.from - a.from)) s = s.slice(0, sp.from) + " " + s.slice(sp.to);
  s = s.replace(LEAD, "");
  s = s.replace(/\b(in the|por la|de la)\s+(morning|evening|afternoon|tarde|noche|ma[nñ]ana)\b|בבוקר|בערב|אחה["״]?צ/gi, " ");
  const tidy = (v: string) => v.replace(/\s+/g, " ").replace(/^[\s,.;:!?–—-]+|[\s,;:–—-]+$/g, "").trim();
  s = tidy(s);
  for (let i = 0; i < 4; i++) s = tidy(s.replace(FILLER_START, " ").replace(FILLER_END, " "));
  return (s.charAt(0).toLocaleUpperCase() + s.slice(1)).slice(0, 120);
}

/**
 * 2.1.1 (NAT-056), 2.1.2: the Place field gets the place, not the whole title. "Dinner at Le Train Bleu" -> "Le Train Bleu".
 * Only a leading activity word (with a few words after it, like "with Dana") followed by a connector is cut:
 * en at/in/to/@/of/for, es en/a/al/con/para/de, he bet/lamed prefixes (attached, or joined with a hyphen: ב-X, ל-X).
 * Without a connector the title is kept as is ("Colosseum", "Le Train Bleu", "Lunch with Dana").
 * A ל or ב that starts a real word is never cut: the prefix is only looked at right after a known activity word,
 * and a word that starts with ב/ל and has no hyphen is kept whole if the rest would be too short.
 */
const ACTIVITY_BASE = /(?:dinner|lunch|breakfast|brunch|meal|supper|drinks?|coffee|dessert|reservation|table|tour|guided tour|boat tour|walking tour|visit|tickets?|entry|show|concert|movie|class|tasting|train|flight|bus|ferry|taxi|transfer|ride|check[- ]?in|check[- ]?out|stay|spa|massage|meeting|picnic|shopping|walk|sunset|cena|almuerzo|comida|desayuno|merienda|caf[eé]|bebidas|reserva|mesa|visita|recorrido|excursi[oó]n|entradas?|espect[aá]culo|concierto|clase|cata|tren|vuelo|autob[uú]s|ferry|taxi|traslado|estancia|spa|masaje|reuni[oó]n|paseo|ארוחת ערב|ארוחת בוקר|ארוחת צהריים|ארוחה|קפה|שתייה|הזמנה|סיור מודרך|סיור|טיול|ביקור|כרטיסים|כרטיס|הופעה|סרט|שיעור|טעימות|רכבת|טיסה|אוטובוס|מעבורת|מונית|העברה|שהייה|ספא|עיסוי|פגישה|פיקניק|קניות|הליכה|שקיעה)/.source;
// "Coffee with Dana at X", "Lunch with my sister at X", "café con Dana en X": up to three words between.
const ACTIVITY = ACTIVITY_BASE + "(?:\\s+(?:with|con|עם)\\s+\\S+(?:\\s+\\S+){0,2})?";
const EN_ES_CONN = new RegExp("^" + ACTIVITY + "(?:\\s+(?:at|in|to|of|for|en|a|al|para|de)|\\s*@)\\s+(?:the\\s+|la\\s+|el\\s+|los\\s+|las\\s+)?(.+)$", "i");
// Hebrew connectors are prefixes: bet + "Le Train Bleu". The prefix must be followed by a letter, or a hyphen then a letter.
const HE_CONN = new RegExp("^" + ACTIVITY + "\\s+[בל](-)?(?=[\\u0590-\\u05FFa-z0-9])(.+)$", "i");
// A title that is only "ל-X" / "ב-X" (hyphen marks the prefix).
const HE_ONLY = /^[בל]-([\u0590-\u05FFa-z0-9].*)$/i;

/** Words that start with ב or ל as part of the word, so the letter is not a prefix ("טיול לטרון"). */
const HE_STARTS_WITH_PREFIX = new Set(["לטרון", "בית לחם", "באר שבע", "בית שאן", "בית שמש", "לוד", "לבנון", "לטביה", "בית", "בית לחם", "באר", "בני", "בת", "בגדד", "בודפשט", "בוסטון", "ברצלונה", "ברלין", "בריסל", "בלגיה", "בולגריה", "בנגקוק", "בואנוס", "בוגוטה", "בולטימור", "באלי", "בייג'ינג", "בייג׳ינג"]);

const tidyPlace = (v: string) => v.replace(/\s+/g, " ").replace(/^[\s,.;:!?–—-]+|[\s,;:–—-]+$/g, "").trim();
const cap = (v: string) => v.charAt(0).toLocaleUpperCase() + v.slice(1);

// Web only (the app 2.1.2 rule takes the first connector): "Table for two at Nobu" must give "Nobu", not "Two at Nobu".
// A for/para (or Hebrew lamed) followed by a party size is not a place connector. Then the last at/in/en
// (or Hebrew bet) connector after the party size wins, when there is one.
const PARTY_EN_ES = "(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|a couple|uno|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|una pareja)";
const PARTY_HE = "(?:\\d+|אחד|אחת|שניים|שתיים|שני|שתי|שלושה|שלוש|ארבעה|ארבע|חמישה|חמש|שישה|שש|שבעה|שבע|שמונה|תשעה|תשע|עשרה|עשר|זוג)";
const FOR_PARTY = new RegExp("^" + ACTIVITY + "\\s+(?:for|para)\\s+" + PARTY_EN_ES + "(?=\\s|$)", "i");
const LAST_AT_EN = /(?:^|\s)(?:at|in|en)\s+(?:the\s+|la\s+|el\s+|los\s+|las\s+)?(\S.*)$/i;
const HE_LAMED_PARTY = new RegExp("^" + ACTIVITY + "\\s+ל-?" + PARTY_HE + "(?=\\s|$)", "i");
const HE_LAST_BET = /(?:^|\s)ב(-)?(?=[\u0590-\u05FFa-z0-9])(.+)$/i;

function placeAfterPartySize(s: string): string | null {
  const en = FOR_PARTY.exec(s);
  if (en) {
    const rest = s.slice(en[0].length);
    const at = LAST_AT_EN.exec(rest);
    if (at) { const p = tidyPlace(at[1]); if (p) return cap(p); }
    return s;
  }
  const he = HE_LAMED_PARTY.exec(s);
  if (he) {
    const rest = s.slice(he[0].length);
    const bet = HE_LAST_BET.exec(rest);
    if (bet) {
      const p = tidyPlace(bet[2]);
      const words = bet[2].trim().replace(/\s+/g, " ").split(" ");
      if (!bet[1]) {
        const full = ["ב" + words[0], "ב" + words.slice(0, 2).join(" ")];
        if (full.some((w) => HE_STARTS_WITH_PREFIX.has(w))) return cap(tidyPlace("ב" + bet[2]));
      }
      if (p) return cap(p);
    }
    return s;
  }
  return null;
}

export function placeFromTitle(title: string): string {
  const s = title.trim();
  const party = placeAfterPartySize(s);
  if (party !== null) return party;
  const only = HE_ONLY.exec(s);
  if (only) { const p = tidyPlace(only[1]); return p ? cap(p) : s; }
  const en = EN_ES_CONN.exec(s);
  if (en) { const p = tidyPlace(en[1]); return p ? cap(p) : s; }
  const he = HE_CONN.exec(s);
  if (he) {
    const hyphen = !!he[1];
    const p = tidyPlace(he[2]);
    // No hyphen: "למוזיאון" is prefix + place, but "לטרון" is one word. Keep the whole word when what is left is
    // shorter than 3 letters (a real word is rarely cut down to 1-2 letters by a prefix).
    const hw = he[2].trim().replace(/\s+/g, " ").split(" ");
    if (!hyphen) {
      const pre = s.slice(0, s.length - he[2].length).trimEnd().slice(-1); // the ב or ל before the place
      const full = [pre + hw[0], pre + hw.slice(0, 2).join(" ")];
      if (full.some((w) => HE_STARTS_WITH_PREFIX.has(w))) return s;
    }
    return p ? cap(p) : s;
  }
  return s;
}

export function parseLocal(text: string, ctx: ParseCtx): LocalParse {
  const src = norm(text).trim().slice(0, 300);
  const date = findDate(src, ctx);
  const times = findTimes(src);
  const spans = [...(date ? [date.span] : []), ...times.spans];
  const title = cleanTitle(src, spans);
  const outsideTrip = !!date && !inRange(date.value, ctx);
  return {
    draft: { title, kind: guessKind(src), date: date && !outsideTrip ? date.value : null, start: times.start, end: times.end, placeQuery: placeFromTitle(title), notes: "" },
    outsideTrip,
    found: { date: !!date, time: !!times.start },
  };
}
