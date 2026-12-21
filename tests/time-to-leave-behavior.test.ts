import assert from "node:assert/strict";
import test from "node:test";
import { DUE_SCRIPT } from "@/lib/time-to-leave-send";
import { backfillLeaveIndexStep } from "@/lib/time-to-leave-index";
import { runLua } from "./lua-subset.mjs";

type Z = { m: string; s: number };

function memoryRedis() {
  const store = new Map<string, string>();
  const z: Z[] = [];
  const sets = new Map<string, Set<string>>();
  const redis = (args: (string | number)[]) => {
    const cmd = String(args[0]).toUpperCase();
    const key = String(args[1] ?? "");
    if (cmd === "GET") return store.has(key) ? store.get(key)! : null;
    if (cmd === "SET") { store.set(key, String(args[2])); return "OK"; }
    if (cmd === "DEL") { let n = 0; for (const k of args.slice(1)) if (store.delete(String(k))) n++; return n; }
    if (cmd === "EXISTS") return store.has(key) ? 1 : 0;
    if (cmd === "ZRANGEBYSCORE") {
      const min = String(args[2]);
      const max = Number(args[3]);
      const exclusive = min.startsWith("(");
      const low = Number(exclusive ? min.slice(1) : min);
      return z.filter((x) => (exclusive ? x.s > low : x.s >= low) && x.s <= max).sort((a, b) => a.s - b.s).map((x) => x.m);
    }
    if (cmd === "ZREM") {
      const remove = new Set(args.slice(2).map(String));
      for (let i = z.length - 1; i >= 0; i--) if (remove.has(z[i].m)) z.splice(i, 1);
      return 1;
    }
    if (cmd === "SREM") {
      const set = sets.get(key);
      if (set) for (const m of args.slice(2)) set.delete(String(m));
      return 1;
    }
    if (cmd === "MGET") return args.slice(1).map((k) => store.get(String(k)) ?? null);
    if (cmd === "SCAN") {
      const keys = [...store.keys()].filter((k) => k.startsWith("white-glove:account-data:"));
      return ["0", keys];
    }
    if (cmd === "SMEMBERS") return [...(sets.get(key) ?? [])];
    if (cmd === "ZRANGE") return z.map((x) => x.m);
    if (cmd === "ZADD") {
      for (let i = 2; i + 1 < args.length; i += 2) {
        const score = Number(args[i]);
        const member = String(args[i + 1]);
        const existing = z.find((x) => x.m === member);
        if (existing) existing.s = score;
        else z.push({ m: member, s: score });
      }
      return 1;
    }
    if (cmd === "SADD") {
      const set = sets.get(key) ?? new Set<string>();
      for (const m of args.slice(2)) set.add(String(m));
      sets.set(key, set);
      return 1;
    }
    throw new Error("unsupported " + cmd);
  };
  return { store, z, redis };
}

const NOW = 1_000_000;
const DEP = NOW + 60 * 60_000;
const LEAD = 3 * 3600_000;
const CLAIM = 5 * 60_000;

function runDue(db: ReturnType<typeof memoryRedis>) {
  const out = runLua(DUE_SCRIPT, { redis: db.redis, ARGV: [NOW, LEAD, CLAIM], KEYS: ["white-glove:time-to-leave:index"] }) as string[];
  return JSON.parse(out[0]) as { backfill?: boolean; missing?: boolean; due?: number; skipped?: number; send?: unknown[]; reasons?: string[] };
}

function seedLive(db: ReturnType<typeof memoryRedis>, owner: string, tripId: string, flightId: string, recordKey: string) {
  const member = JSON.stringify([owner, tripId, flightId]);
  db.z.push({ m: member, s: DEP });
  db.store.set("white-glove:account:" + owner, JSON.stringify({ email: owner }));
  db.store.set("white-glove:account-data:" + owner, JSON.stringify({
    trips: [{ id: tripId, travelerPublication: { itinerary: { flights: [{ id: flightId }] } } }],
  }));
  db.store.set("white-glove:time-to-leave:prepared:" + member, JSON.stringify({
    v: 1,
    departureMs: DEP,
    recipients: [{ email: "traveler@example.com", recordKey, lang: "en", token: null, subject: "s", html: "h", text: "t" }],
  }));
  return member;
}

test("unfinished backfill still claims a due recipient from its prepared copy", () => {
  const db = memoryRedis();
  const recordKey = "white-glove:time-to-leave:claim1";
  seedLive(db, "owner@example.com", "trip1", "flight1", recordKey);
  const result = runDue(db);
  assert.equal(result.due, 1);
  assert.match(String(db.store.get(recordKey)), /^sending:/);
  assert.equal(Array.isArray(result.send) ? result.send.length : 0, 1);
});

test("a deleted owner is dropped and counted as skipped", () => {
  const db = memoryRedis();
  db.store.set("white-glove:time-to-leave:backfill-done", "1");
  const owner = "gone@example.com";
  const member = JSON.stringify([owner, "trip1", "flight1"]);
  db.z.push({ m: member, s: DEP });
  db.store.set("white-glove:time-to-leave:prepared:" + member, JSON.stringify({
    v: 1, departureMs: DEP, recipients: [{ email: "traveler@example.com", recordKey: "white-glove:time-to-leave:gone", lang: "en" }],
  }));
  const result = runDue(db);
  assert.equal(result.due ?? 0, 1);
  assert.equal(result.skipped ?? 0, 1);
  assert.deepEqual(result.reasons, ["dropped"]);
  assert.equal(db.z.some((x) => x.m === member), false);
  assert.equal(db.store.has("white-glove:time-to-leave:prepared:" + member), false);
});

test("a deleted trip is dropped and counted as skipped", () => {
  const db = memoryRedis();
  db.store.set("white-glove:time-to-leave:backfill-done", "1");
  const owner = "owner@example.com";
  const member = JSON.stringify([owner, "missing-trip", "flight1"]);
  db.z.push({ m: member, s: DEP });
  db.store.set("white-glove:account:" + owner, "{}");
  db.store.set("white-glove:account-data:" + owner, JSON.stringify({ trips: [{ id: "other", travelerPublication: { itinerary: { flights: [{ id: "flight1" }] } } }] }));
  db.store.set("white-glove:time-to-leave:prepared:" + member, JSON.stringify({ v: 1, departureMs: DEP, recipients: [] }));
  const result = runDue(db);
  assert.equal(result.due ?? 0, 1);
  assert.equal(result.skipped ?? 0, 1);
  assert.deepEqual(result.reasons, ["dropped"]);
  assert.equal(db.z.some((x) => x.m === member), false);
});

test("a removed flight is dropped and counted as skipped", () => {
  const db = memoryRedis();
  db.store.set("white-glove:time-to-leave:backfill-done", "1");
  const owner = "owner@example.com";
  const member = JSON.stringify([owner, "trip1", "removed-flight"]);
  db.z.push({ m: member, s: DEP });
  db.store.set("white-glove:account:" + owner, "{}");
  db.store.set("white-glove:account-data:" + owner, JSON.stringify({ trips: [{ id: "trip1", travelerPublication: { itinerary: { flights: [{ id: "other-flight" }] } } }] }));
  db.store.set("white-glove:time-to-leave:prepared:" + member, JSON.stringify({ v: 1, departureMs: DEP, recipients: [] }));
  const result = runDue(db);
  assert.equal(result.due ?? 0, 1);
  assert.equal(result.skipped ?? 0, 1);
  assert.deepEqual(result.reasons, ["dropped"]);
  assert.equal(db.z.some((x) => x.m === member), false);
});

test("a live due flight is claimed and returned to send", () => {
  const db = memoryRedis();
  db.store.set("white-glove:time-to-leave:backfill-done", "1");
  const recordKey = "white-glove:time-to-leave:live";
  seedLive(db, "owner@example.com", "trip1", "flight1", recordKey);
  const result = runDue(db);
  assert.equal(result.due, 1);
  assert.equal(Array.isArray(result.send) ? result.send.length : 0, 1);
  assert.match(String(db.store.get(recordKey)), /^sending:/);
});

test("backfill chunks advance and set the marker when the scan finishes", async () => {
  const db = memoryRedis();
  process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "t";
  for (let i = 1; i <= 4; i++) {
    const email = "acct" + i + "@example.com";
    db.store.set("white-glove:account-data:" + email, JSON.stringify({ trips: [] }));
  }
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "null"));
    const href = String(url);
    if (href.endsWith("/pipeline")) {
      const rows = (body as (string | number)[][]).map((cmd) => ({ result: db.redis(cmd) }));
      return new Response(JSON.stringify(rows), { status: 200 });
    }
    return new Response(JSON.stringify({ result: db.redis(body as (string | number)[]) }), { status: 200 });
  }) as typeof fetch;
  try {
    const seen: Array<string | null> = [];
    for (let i = 0; i < 6; i++) {
      const done = await backfillLeaveIndexStep(NOW);
      seen.push(db.store.get("white-glove:time-to-leave:backfill-done") ?? null);
      if (done) break;
    }
    assert.equal(db.store.get("white-glove:time-to-leave:backfill-done"), "1");
    assert.ok(seen.length >= 2, "marker is set after more than one chunk");
    assert.equal(seen[0], null, "first chunk does not finish a multi-account scan");
  } finally {
    globalThis.fetch = real;
  }
});
