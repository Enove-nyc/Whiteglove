import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  RING_SECONDS,
  endCallWithChange,
  joinCall,
  readCallWithExpiry,
  readLastCall,
  startCall,
  statusWithPresence,
  type Cmd,
} from "@/lib/trip-call-store";

function memoryCmd(): { cmd: Cmd; history: () => unknown[] } {
  const store = new Map<string, string>();
  const lists = new Map<string, string[]>();
  const cmd: Cmd = async <T,>(args: (string | number)[]) => {
    const op = String(args[0]).toUpperCase();
    if (op === "GET") return (store.get(String(args[1])) ?? null) as T;
    if (op === "SET") { store.set(String(args[1]), String(args[2])); return "OK" as T; }
    if (op === "DEL") return (store.delete(String(args[1])) ? 1 : 0) as T;
    if (op === "EVAL") {
      // writeCallHistory atomic SET NX + RPUSH
      const chatKey = String(args[3]);
      const markKey = String(args[4]);
      const entry = String(args[5]);
      if (store.has(markKey)) return 0 as T;
      store.set(markKey, "1");
      const arr = lists.get(chatKey) ?? [];
      arr.push(entry);
      lists.set(chatKey, arr);
      return 1 as T;
    }
    return null as T;
  };
  return { cmd, history: () => (lists.get("white-glove:trip-group:g") ?? []).map((x) => JSON.parse(x)) };
}

describe("NAT-076: 60 s hard ring cap and once-only call-over on expiry-on-read", () => {
  test("RING_SECONDS is 60 and startCall stores ringStartedAt", async () => {
    assert.equal(RING_SECONDS, 60);
    const { cmd } = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 10_000, "Alice");
    assert.equal(call.ringStartedAt, 10_000);
    assert.equal(call.expiresAt, 70_000);
  });

  test("caller status checks that extend expiresAt still end at ringStartedAt + 60 s with call-over once", async () => {
    const { cmd, history } = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 1_000, "Alice");
    await joinCall(cmd, "g", "alice", call.id, 2_000);
    // Caller polls at +45 s (extends expiresAt to +105 s)
    const mid = await statusWithPresence(cmd, "g", "alice", 46_000);
    assert.equal(mid.over, null);
    assert.equal(mid.call?.state, "ringing");
    // At +60 s from ringStartedAt (61_000), ring ends even though expiresAt is 106_000
    const end = await statusWithPresence(cmd, "g", "alice", 61_000);
    assert.equal(end.over, "cancelled");
    assert.equal(end.call?.id, call.id);
    // History written once as missed, lastCall set to missed
    const rows = history() as { id: string; text: string }[];
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, call.id);
    assert.equal(rows[0].text, "missed");
    const last = await readLastCall(cmd, "g", "alice", 61_500);
    assert.equal(last?.reason, "missed");
    // Second status check produces no duplicate over signal
    const again = await statusWithPresence(cmd, "g", "alice", 62_000);
    assert.equal(again.over, null);
    assert.equal(again.call, null);
  });

  test("callee quick join+leave that extends expiresAt still ends at ringStartedAt + 60 s", async () => {
    const { cmd } = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 1_000, "Alice");
    await joinCall(cmd, "g", "alice", call.id, 2_000);
    await joinCall(cmd, "g", "bob", call.id, 50_000);
    // Bob leaves within MIN_CONNECTED_MS (< 5 s): call returns to ringing with expiresAt = 112_000
    const left = await endCallWithChange(cmd, "g", "bob", call.id, 52_000);
    assert.equal(left.over, null);
    assert.equal(left.call?.state, "ringing");
    // Still ends at ringStartedAt + 60 s (61_000)
    const r = await readCallWithExpiry(cmd, "g", 61_000);
    assert.equal(r.call, null);
    assert.equal(r.expired?.id, call.id);
    // Duplicate expiry check returns expired: null
    const r2 = await readCallWithExpiry(cmd, "g", 61_001);
    assert.equal(r2.expired, null);
  });

  test("an answered active call is NOT ended at 60 s by ringStartedAt", async () => {
    const { cmd } = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 1_000, "Alice");
    await joinCall(cmd, "g", "alice", call.id, 2_000);
    await joinCall(cmd, "g", "bob", call.id, 5_000);
    const active = await readCallWithExpiry(cmd, "g", 70_000);
    assert.equal(active.call?.state, "active");
    assert.equal(active.expired, null);
  });
});

describe("missed call history entry is stamped with the real ring end", () => {
  test("extended expiresAt: the missed entry shows ringStartedAt + 60 s, not the extended expiry or the late read", async () => {
    const { cmd, history } = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 1_000, "Alice");
    await joinCall(cmd, "g", "alice", call.id, 2_000);
    // Caller checks at +36 s: the old extend behavior moves expiresAt to 97_000.
    await statusWithPresence(cmd, "g", "alice", 37_000);
    const stored = JSON.parse((await cmd<string | null>(["GET", "white-glove:trip-call:g"])) ?? "null") as { expiresAt: number } | null;
    assert.ok(stored && stored.expiresAt > 61_000, "expiresAt was extended past the cap");
    // The next read comes at +69 s, after the ring really ended at 61_000.
    await statusWithPresence(cmd, "g", "alice", 70_000);
    const rows = history() as { id: string; text: string; at: string }[];
    assert.equal(rows.length, 1);
    assert.equal(rows[0].text, "missed");
    assert.equal(Date.parse(rows[0].at), 61_000);
  });

  test("not extended: the missed entry shows expiresAt (ringStartedAt + 60 s)", async () => {
    const { cmd, history } = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 5_000, "Alice");
    await readCallWithExpiry(cmd, "g", 80_000);
    const rows = history() as { id: string; text: string; at: string }[];
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, call.id);
    assert.equal(rows[0].text, "missed");
    assert.equal(Date.parse(rows[0].at), 65_000);
  });

  test("the caller cancelling a ringing call stamps the moment it was cancelled", async () => {
    const { cmd, history } = memoryCmd();
    const { call } = await startCall(cmd, "g", "alice", 1_000, "Alice");
    await endCallWithChange(cmd, "g", "alice", call.id, 20_000);
    const rows = history() as { text: string; at: string }[];
    assert.equal(rows.length, 1);
    assert.equal(Date.parse(rows[0].at), 20_000);
  });
});
