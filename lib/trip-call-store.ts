import { randomUUID } from "node:crypto";

/**
 * One open voice call per trip group, in Redis (the trip chat's Upstash store). Ringing calls expire after
 * RING_SECONDS if nobody joins (the caller's status checks keep it open while they wait); a connected call is kept while someone is in it (refreshed on every join).
 */
export type StoredCall = { id: string; startedBy: string; state: "ringing" | "active"; joined: string[]; declined: string[]; expiresAt: number };
export type CallView = { id: string; state: "ringing" | "active" | "ended" | "declined"; incoming: boolean; expiresAt: string };
export type Cmd = <T>(args: (string | number)[]) => Promise<T>;

export const RING_SECONDS = 90;
export const ACTIVE_SECONDS = 2 * 60 * 60;
const key = (group: string) => "white-glove:trip-call:" + group;

export async function readCall(cmd: Cmd, group: string, now = Date.now()): Promise<StoredCall | null> {
  const raw = await cmd<string | null>(["GET", key(group)]);
  if (!raw) return null;
  try {
    const call = JSON.parse(raw) as StoredCall;
    return call.expiresAt > now ? call : null;
  } catch { return null; }
}
async function save(cmd: Cmd, group: string, call: StoredCall, now: number) {
  await cmd(["SET", key(group), JSON.stringify(call), "EX", Math.max(1, Math.ceil((call.expiresAt - now) / 1000))]);
}

export function viewFor(call: StoredCall | null, memberId: string): CallView | null {
  if (!call) return null;
  if (call.declined.includes(memberId) && !call.joined.includes(memberId)) return null;
  const incoming = call.startedBy !== memberId && !call.joined.includes(memberId);
  return { id: call.id, state: call.state, incoming, expiresAt: new Date(call.expiresAt).toISOString() };
}

/** Start a call, or return the trip's call that is already open (so a second "start" joins it). */
export async function startCall(cmd: Cmd, group: string, memberId: string, now = Date.now()): Promise<{ call: StoredCall; created: boolean }> {
  const open = await readCall(cmd, group, now);
  if (open) return { call: open, created: false };
  const call: StoredCall = { id: randomUUID(), startedBy: memberId, state: "ringing", joined: [], declined: [], expiresAt: now + RING_SECONDS * 1000 };
  await save(cmd, group, call, now);
  return { call, created: true };
}

/**
 * The caller is still waiting: a status check from the caller moves a ringing call's end to RING_SECONDS from now.
 * Anyone else's check, or a call that is no longer ringing, leaves it as it is. Returns the call as stored.
 */
export async function extendRing(cmd: Cmd, group: string, memberId: string, now = Date.now()): Promise<StoredCall | null> {
  const call = await readCall(cmd, group, now);
  if (!call || call.state !== "ringing" || call.startedBy !== memberId) return call;
  call.expiresAt = Math.max(call.expiresAt, now + RING_SECONDS * 1000);
  await save(cmd, group, call, now);
  return call;
}

export async function joinCall(cmd: Cmd, group: string, memberId: string, callId: string, now = Date.now()): Promise<StoredCall | null> {
  const call = await readCall(cmd, group, now);
  if (!call || call.id !== callId) return null;
  if (!call.joined.includes(memberId)) call.joined.push(memberId);
  call.declined = call.declined.filter((m) => m !== memberId);
  const others = call.joined.filter((m) => m !== call.startedBy).length;
  if (others > 0 || call.joined.length >= 2) { call.state = "active"; call.expiresAt = now + ACTIVE_SECONDS * 1000; }
  await save(cmd, group, call, now);
  return call;
}

export async function declineCall(cmd: Cmd, group: string, memberId: string, callId: string, now = Date.now()): Promise<void> {
  const call = await readCall(cmd, group, now);
  if (!call || call.id !== callId || call.startedBy === memberId) return;
  if (!call.declined.includes(memberId)) call.declined.push(memberId);
  await save(cmd, group, call, now);
}

/** Leave. The last one out ends the call for everyone. */
export async function endCall(cmd: Cmd, group: string, memberId: string, callId: string, now = Date.now()): Promise<void> {
  const call = await readCall(cmd, group, now);
  if (!call || call.id !== callId) return;
  call.joined = call.joined.filter((m) => m !== memberId);
  if (call.joined.length === 0) { await cmd(["DEL", key(group)]); return; }
  await save(cmd, group, call, now);
}

export const roomName = (group: string, callId: string) => "wgi-" + group.slice(0, 40) + "-" + callId;
