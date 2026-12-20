/**
 * QUICK-ADD COUNTERS (app 2.1.0 AI quick add, server spec §1.4 and §2).
 *
 * One SQLite-backed Durable Object (free plan) holds every counter, so the
 * counts hold across isolates and nothing is written to Workers KV:
 *   - per traveler: 10 AI reads a minute, 60 a day;
 *   - global AI reads: just under gemini-3.5-flash-lite's free tier
 *     (15 a minute, 500 a day, per project), and the key is shared with Ask AI,
 *     so the caps leave it room: 10 a minute and 300 a day (the day counted
 *     from midnight Pacific, when Google's daily quota resets);
 *   - place search: at most one request a second to Nominatim, in total.
 *
 * The Worker calls it through the QUICK_ADD_LIMITS binding. Without the binding
 * (next dev, unit tests) the same rules run in this isolate's memory.
 */

export const TRAVELER_PER_MINUTE = 10;
export const TRAVELER_PER_DAY = 60;
export const GLOBAL_PER_MINUTE = 10;
export const GLOBAL_PER_DAY = 300;
export const NOMINATIM_GAP_MS = 1000;

export type LimitAnswer = { ok: true } | { ok: false; retryAfter: number; scope: "traveler" | "global" };

type Sql = { exec(query: string, ...bindings: unknown[]): { toArray(): Record<string, unknown>[] } };
type State = { storage: { sql: Sql } };

/** The day in Pacific time, where Google's daily quota resets. */
export function pacificDay(now: number): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now));
}
function secondsToPacificMidnight(now: number): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(now));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return Math.max(1, 86_400 - (get("hour") * 3600 + get("minute") * 60 + get("second")));
}

type Store = {
  /** Count in a fixed window; returns the count after adding one. */
  bump(key: string, windowMs: number, now: number): void;
  read(key: string, now: number): number;
  write(key: string, value: number): void;
};

const localRows: Map<string, { count: number; resetAt: number }> = new Map<string, { count: number; resetAt: number }>();
/** Unit tests only: forget the in-memory counts. */
export function resetLocalLimits() { localRows.clear(); }

function memoryStore(shared = false): Store {
  const rows = shared ? localRows : new Map<string, { count: number; resetAt: number }>();
  return {
    bump(key, windowMs, now) {
      const row = rows.get(key);
      if (!row || row.resetAt <= now) rows.set(key, { count: 1, resetAt: now + windowMs });
      else row.count += 1;
    },
    read(key, now) { const row = rows.get(key); return row && row.resetAt > now ? row.count : 0; },
    write(key, value) { rows.set(key, { count: value, resetAt: Number.MAX_SAFE_INTEGER }); },
  };
}

function sqlStore(sql: Sql): Store {
  sql.exec("CREATE TABLE IF NOT EXISTS counters (k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset_at INTEGER NOT NULL)");
  return {
    bump(key, windowMs, now) {
      sql.exec(
        "INSERT INTO counters (k, n, reset_at) VALUES (?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN reset_at <= ? THEN 1 ELSE n + 1 END, reset_at = CASE WHEN reset_at <= ? THEN excluded.reset_at ELSE reset_at END",
        key, now + windowMs, now, now,
      );
    },
    read(key, now) {
      const row = sql.exec("SELECT n FROM counters WHERE k = ? AND reset_at > ?", key, now).toArray()[0] as { n: number } | undefined;
      return row?.n ?? 0;
    },
    write(key, value) {
      sql.exec("INSERT INTO counters (k, n, reset_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET n = excluded.n", key, value, Number.MAX_SAFE_INTEGER);
      if (Math.random() < 0.02) sql.exec("DELETE FROM counters WHERE reset_at <= ?", Date.now() - 2 * 86_400_000);
    },
  };
}

/** The rules, over any store. Tests drive it with a clock. */
export function limitsOver(store: Store) {
  return {
    /** One AI read by this traveler. Counts only when every limit allows it. */
    aiRead(traveler: string, now: number): LimitAnswer {
      const minute = Math.floor(now / 60_000);
      const day = pacificDay(now);
      const minuteRetry = Math.max(1, Math.ceil(((minute + 1) * 60_000 - now) / 1000));
      const checks: { key: string; limit: number; scope: "traveler" | "global"; retry: number }[] = [
        { key: "t:" + traveler + ":m:" + minute, limit: TRAVELER_PER_MINUTE, scope: "traveler", retry: minuteRetry },
        { key: "t:" + traveler + ":d:" + day, limit: TRAVELER_PER_DAY, scope: "traveler", retry: secondsToPacificMidnight(now) },
        { key: "g:m:" + minute, limit: GLOBAL_PER_MINUTE, scope: "global", retry: minuteRetry },
        { key: "g:d:" + day, limit: GLOBAL_PER_DAY, scope: "global", retry: secondsToPacificMidnight(now) },
      ];
      for (const c of checks) {
        if (store.read(c.key, now) >= c.limit) return { ok: false, retryAfter: c.retry, scope: c.scope };
      }
      for (const c of checks) store.bump(c.key, 2 * 86_400_000, now);
      return { ok: true };
    },
    /** May the Worker call Nominatim now? At most once a second, in total. */
    nominatimSlot(now: number): { ok: true } | { ok: false; retryAfter: number } {
      const last = store.read("nominatim:last", now);
      if (last && now >= last && now - last < NOMINATIM_GAP_MS) return { ok: false, retryAfter: 1 };
      store.write("nominatim:last", now);
      return { ok: true };
    },
  };
}

export { memoryStore as memoryLimitsStore };

export class QuickAddLimits {
  private rules: ReturnType<typeof limitsOver>;
  constructor(state: State) {
    this.rules = limitsOver(sqlStore(state.storage.sql));
  }
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();
    if (url.pathname === "/ai") return Response.json(this.rules.aiRead((url.searchParams.get("t") ?? "unknown").slice(0, 200), now));
    if (url.pathname === "/nominatim") return Response.json(this.rules.nominatimSlot(now));
    return new Response(null, { status: 404 });
  }
}

type LimitsBinding = { idFromName(name: string): unknown; get(id: unknown): { fetch(input: string): Promise<Response> } };

async function binding(): Promise<LimitsBinding | null> {
  try {
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    return (getCloudflareContext().env as unknown as { QUICK_ADD_LIMITS?: LimitsBinding }).QUICK_ADD_LIMITS ?? null;
  } catch {
    return null;
  }
}

const local = limitsOver(memoryStore(true));

export async function countAiRead(traveler: string): Promise<LimitAnswer> {
  const b = await binding();
  if (!b) return local.aiRead(traveler, Date.now());
  try {
    const res = await b.get(b.idFromName("global")).fetch("https://quick-add-limits/ai?t=" + encodeURIComponent(traveler));
    return (await res.json()) as LimitAnswer;
  } catch {
    // The counter can't be reached: don't spend the shared free quota blind.
    return { ok: false, retryAfter: 30, scope: "global" };
  }
}

export async function takeNominatimSlot(): Promise<{ ok: true } | { ok: false; retryAfter: number }> {
  const b = await binding();
  if (!b) return local.nominatimSlot(Date.now());
  try {
    const res = await b.get(b.idFromName("global")).fetch("https://quick-add-limits/nominatim");
    return (await res.json()) as { ok: true } | { ok: false; retryAfter: number };
  } catch {
    return { ok: false, retryAfter: 1 };
  }
}
