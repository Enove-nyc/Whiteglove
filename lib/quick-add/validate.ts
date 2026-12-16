import { QUICK_KINDS, inRange, type ParseCtx, type QuickDraft, type QuickKind } from "./local-parse";

/**
 * 2.1.0 quick add: every AI answer (server or on the phone) is checked here before the app uses any of it.
 * Wrong or missing parts are dropped (and filled from the plain reader or left for the traveler), never guessed.
 */
export type Validated = { ok: true; draft: QuickDraft; dropped: string[] } | { ok: false; reason: "not_object" | "no_title" };

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const SYNONYMS: Record<string, QuickKind> = {
  sight: "sight", activity: "sight", attraction: "sight", tour: "sight", museum: "sight", event: "sight", show: "sight",
  meal: "meal", food: "meal", restaurant: "meal", dining: "meal",
  travel: "travel", transport: "travel", transfer: "travel", flight: "travel", train: "travel",
  rest: "rest", stay: "rest", lodging: "rest", hotel: "rest", break: "rest",
};
const clean = (v: unknown, max: number): string =>
  typeof v === "string" ? v.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
const realDate = (d: string) => { const x = new Date(d + "T12:00:00Z"); return !Number.isNaN(x.getTime()) && x.toISOString().slice(0, 10) === d; };

export function validateDraft(raw: unknown, ctx: Pick<ParseCtx, "start" | "end">): Validated {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, reason: "not_object" };
  const o = raw as Record<string, unknown>;
  const dropped: string[] = [];
  const title = clean(o.title, 120);
  if (!title) return { ok: false, reason: "no_title" };
  const typeRaw = clean(o.type ?? o.kind, 20).toLowerCase();
  const kind: QuickKind = SYNONYMS[typeRaw] ?? (QUICK_KINDS.includes(typeRaw as QuickKind) ? (typeRaw as QuickKind) : "sight");
  if (typeRaw && !SYNONYMS[typeRaw]) dropped.push("type");
  let date: string | null = null;
  if (o.date != null && o.date !== "") {
    const d = clean(o.date, 10);
    if (DATE.test(d) && realDate(d) && inRange(d, ctx)) date = d; else dropped.push("date");
  }
  const time = (key: string): string | null => {
    const v = o[key];
    if (v == null || v === "") return null;
    const c = clean(v, 5);
    if (CLOCK.test(c)) return c;
    dropped.push(key);
    return null;
  };
  const start = time("startTime") ?? time("start");
  let end = time("endTime") ?? time("end");
  if (end && (!start || end <= start)) { dropped.push("endTime"); end = null; }
  const placeQuery = clean(o.placeQuery ?? o.place, 200);
  const notes = clean(o.notes, 500);
  return { ok: true, draft: { title, kind, date, start, end, placeQuery, notes }, dropped };
}

/** Pulls the first JSON object out of a model's text answer (it may wrap it in prose or a code fence). */
export function jsonFromText(text: string): unknown {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; }
}
