import assert from "node:assert/strict";
import test from "node:test";
import { backfillLeaveIndexStep } from "@/lib/leave-backfill-step";
import { bookedDepartureMs } from "@/lib/time-to-leave";

type Z = { m: string; s: number };

function memory() {
  const store = new Map<string, string>();
  const z: Z[] = [];
  const sets = new Map<string, Set<string>>();
  const redis = (args: (string | number)[]) => {
    const cmd = String(args[0]).toUpperCase();
    const key = String(args[1] ?? "");
    if (cmd === "GET") return store.has(key) ? store.get(key)! : null;
    if (cmd === "SET") { store.set(key, String(args[2])); return "OK"; }
    if (cmd === "DEL") { let n = 0; for (const k of args.slice(1)) if (store.delete(String(k))) n++; return n; }
    if (cmd === "EXISTS") return store.has(key) || sets.has(key) ? 1 : 0;
    if (cmd === "MGET") return args.slice(1).map((k) => store.get(String(k)) ?? null);
    if (cmd === "SCAN") return ["0", [...store.keys()].filter((k) => k.startsWith("white-glove:account-data:"))];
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
  return { store, z, sets, redis };
}

function mockFetch(db: ReturnType<typeof memory>) {
  const real = globalThis.fetch;
  globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "null")) as (string | number)[][];
    return new Response(JSON.stringify(body.map((cmd) => ({ result: db.redis(cmd) }))), { status: 200 });
  }) as typeof fetch;
  return () => { globalThis.fetch = real; };
}

test("light backfill indexes one unindexed account per run and then sets the marker", async () => {
  const db = memory();
  process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "t";
  const flight = { id: "f1", from: "New York (JFK)", date: "2027-06-20", departTime: "12:10" };
  for (let i = 1; i <= 3; i++) {
    const email = "light" + i + "@example.com";
    db.store.set("white-glove:account-data:" + email, JSON.stringify({
      trips: [{ id: "t" + i, travelerPublication: { itinerary: { flights: [flight] } } }],
    }));
  }
  const restore = mockFetch(db);
  try {
    const first = await backfillLeaveIndexStep(Date.UTC(2027, 0, 1));
    assert.equal(first, false);
    assert.equal(db.z.length, 1, "one account indexed per run");
    const pending = JSON.parse(String(db.store.get("white-glove:time-to-leave:backfill-pending"))) as string[];
    assert.equal(pending.length, 2);
    let done = false;
    for (let i = 0; i < 6 && !done; i++) done = await backfillLeaveIndexStep(Date.UTC(2027, 0, 1));
    assert.equal(done, true);
    assert.equal(db.store.get("white-glove:time-to-leave:backfill-done"), "1");
    assert.equal(db.z.length, 3);
    const expected = bookedDepartureMs(flight);
    assert.ok(expected);
    assert.equal(db.z[0].s, expected!.ms);
  } finally {
    restore();
  }
});

test("light backfill skips an account the index already has", async () => {
  const db = memory();
  process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "t";
  const email = "already@example.com";
  db.store.set("white-glove:account-data:" + email, JSON.stringify({
    trips: [{ id: "t1", travelerPublication: { itinerary: { flights: [{ id: "f1", from: "JFK", date: "2027-06-20", departTime: "12:10" }] } } }],
  }));
  db.sets.set("white-glove:time-to-leave:index-owner:" + email, new Set(["kept"]));
  const restore = mockFetch(db);
  try {
    await backfillLeaveIndexStep(Date.UTC(2027, 0, 1));
    assert.equal(db.z.length, 0, "already indexed account is not read into the index again");
  } finally {
    restore();
  }
});
