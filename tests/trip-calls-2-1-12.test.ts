/** App 2.1.12 calls (NAT-069, NAT-070): hang-up ends an answered call for everyone left alone, presence timeout, early leave. */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { endCallWithChange, joinCall, joinCallWithChange, readCall, startCall, statusWithPresence, PRESENCE_TIMEOUT_MS, type Cmd } from "@/lib/trip-call-store";

function memoryCmd(): Cmd {
  const m = new Map<string, string>();
  return (async (args: (string | number)[]) => {
    const [op, k, v] = args as string[];
    if (op === "GET") return (m.get(k) ?? null) as never;
    if (op === "SET") { m.set(k, v); return "OK" as never; }
    if (op === "DEL") { m.delete(k); return 1 as never; }
    throw new Error("unexpected " + op);
  }) as Cmd;
}

async function twoPersonCall(cmd: Cmd, t0: number) {
  const { call } = await startCall(cmd, "g", "alice", t0);
  await joinCall(cmd, "g", "alice", call.id, t0);
  await joinCall(cmd, "g", "bob", call.id, t0 + 1000);
  return call.id;
}

describe("NAT-069: a 2-person hang-up ends the call for both", () => {
  test("the caller hangs up: the call is finished and reported ended", async () => {
    const cmd = memoryCmd();
    const t0 = 1_000_000;
    const id = await twoPersonCall(cmd, t0);
    const r = await endCallWithChange(cmd, "g", "alice", id, t0 + 30_000);
    assert.equal(r.over, "ended");
    assert.equal(await readCall(cmd, "g", t0 + 31_000), null);
  });
  test("the callee hangs up: the call is finished, not ringing again", async () => {
    const cmd = memoryCmd();
    const t0 = 1_000_000;
    const id = await twoPersonCall(cmd, t0);
    const r = await endCallWithChange(cmd, "g", "bob", id, t0 + 30_000);
    assert.equal(r.over, "ended");
    assert.equal(await readCall(cmd, "g", t0 + 31_000), null);
  });
  test("a repeat end after the call is over is still a success and changes nothing", async () => {
    const cmd = memoryCmd();
    const t0 = 1_000_000;
    const id = await twoPersonCall(cmd, t0);
    await endCallWithChange(cmd, "g", "bob", id, t0 + 30_000);
    const again = await endCallWithChange(cmd, "g", "bob", id, t0 + 31_000);
    assert.equal(again.over, null);
  });
  test("three people: one leaves and the other two stay connected", async () => {
    const cmd = memoryCmd();
    const t0 = 1_000_000;
    const id = await twoPersonCall(cmd, t0);
    await joinCall(cmd, "g", "carol", id, t0 + 2000);
    const r = await endCallWithChange(cmd, "g", "bob", id, t0 + 30_000);
    assert.equal(r.over, null);
    const call = await readCall(cmd, "g", t0 + 31_000);
    assert.equal(call?.state, "active");
    assert.deepEqual(call?.joined.sort(), ["alice", "carol"]);
  });
  test("a callee who joined and left within 5 s (failed Accept) keeps the older rule", async () => {
    const cmd = memoryCmd();
    const t0 = 1_000_000;
    const id = await twoPersonCall(cmd, t0);
    const r = await endCallWithChange(cmd, "g", "bob", id, t0 + 3000);
    assert.equal(r.over, null);
    assert.equal((await readCall(cmd, "g", t0 + 3000))?.state, "ringing");
  });
  test("the caller cancels while ringing: cancelled", async () => {
    const cmd = memoryCmd();
    const t0 = 1_000_000;
    const { call } = await startCall(cmd, "g", "alice", t0);
    await joinCall(cmd, "g", "alice", call.id, t0);
    const r = await endCallWithChange(cmd, "g", "alice", call.id, t0 + 5000);
    assert.equal(r.over, "cancelled");
  });
});

describe("presence timeout", () => {
  test("a member with no status check for about 60 s counts as left, and the 2-person call ends", async () => {
    const cmd = memoryCmd();
    const t0 = 1_000_000;
    const id = await twoPersonCall(cmd, t0);
    // Alice keeps checking; Bob's phone was killed.
    for (let s = 15; s <= 45; s += 15) await statusWithPresence(cmd, "g", "alice", t0 + 1000 + s * 1000);
    const r = await statusWithPresence(cmd, "g", "alice", t0 + 1000 + PRESENCE_TIMEOUT_MS + 1000);
    assert.equal(r.over, "ended");
    assert.equal(await readCall(cmd, "g", t0 + 70_000), null);
    assert.ok(id);
  });
  test("status checks from both members keep the call open", async () => {
    const cmd = memoryCmd();
    const t0 = 1_000_000;
    await twoPersonCall(cmd, t0);
    for (let s = 15; s <= 120; s += 15) {
      assert.equal((await statusWithPresence(cmd, "g", "alice", t0 + s * 1000)).over, null);
      assert.equal((await statusWithPresence(cmd, "g", "bob", t0 + s * 1000 + 1000)).over, null);
    }
    assert.equal((await readCall(cmd, "g", t0 + 122_000))?.state, "active");
  });
});

describe("NAT-070: a leave that arrives before its join", () => {
  test("callee: leave, then the late join does not put them back", async () => {
    const cmd = memoryCmd();
    const t0 = 1_000_000;
    const { call } = await startCall(cmd, "g", "alice", t0);
    await joinCall(cmd, "g", "alice", call.id, t0);
    const early = await endCallWithChange(cmd, "g", "bob", call.id, t0 + 1000);
    assert.equal(early.over, null);
    const late = await joinCallWithChange(cmd, "g", "bob", call.id, t0 + 2000);
    assert.equal(late.endedByEarlyLeave, undefined);
    const stored = await readCall(cmd, "g", t0 + 3000);
    assert.ok(stored);
    assert.equal(stored!.joined.includes("bob"), false);
  });
  test("caller hangs up before joining: the late join ends the call and is not an error", async () => {
    const cmd = memoryCmd();
    const t0 = 1_000_000;
    const { call } = await startCall(cmd, "g", "alice", t0);
    await endCallWithChange(cmd, "g", "alice", call.id, t0 + 500);
    // The caller had not joined yet, so the older rule already ended nothing; the early leave is remembered.
    const late = await joinCallWithChange(cmd, "g", "alice", call.id, t0 + 1500);
    assert.equal(late.call, null);
    assert.equal(await readCall(cmd, "g", t0 + 2000), null);
  });
});
