import { randomUUID } from "node:crypto";
import { identityKey } from "@/lib/identity";

/**
 * One open voice call per trip group, in Redis (the trip chat's Upstash store). Ringing calls expire after
 * RING_SECONDS if nobody joins (the caller's status checks keep it open while they wait); a connected call is kept while someone is in it (refreshed on every join).
 *
 * App 2.0.6 (versionCode 113) rules:
 *  - Leaving removes only the person who leaves. The call is deleted only when nobody is left in it AND it is not
 *    still ringing for the caller (a callee's failed Accept, "join" then "end", must not delete the call).
 *  - Every leave, join and decline is idempotent.
 *  - One call-history entry per call is written into the trip's General chat (no push), when the call ends, is
 *    cancelled, is declined by everyone, or its ring expires.
 */
export type StoredCall = {
  id: string; startedBy: string; state: "ringing" | "active"; joined: string[]; declined: string[]; expiresAt: number;
  /** When ringing began (NAT-076: hard 60 s cap on ringing regardless of status checks or callee leaves). */
  ringStartedAt?: number;
  /** The caller's display name, kept for the call-history entry (absent on calls stored before 2.0.6). */
  startedByName?: string;
  /** When the first callee joined (the start of the connected time). Absent until someone answers. */
  answeredAt?: number;
  /** When the last callee left a call that the caller was still waiting on; the connected time ends here. */
  answeredEnd?: number;
  /** The caller hung up while others stayed on the call. */
  callerLeft?: boolean;
  /** Last time each joined member was seen (join, or that member's status check), for the presence timeout. */
  seen?: Record<string, number>;
};
export type CallView = { id: string; state: "ringing" | "active" | "ended" | "declined"; incoming: boolean; expiresAt: string };
export type Cmd = <T>(args: (string | number)[]) => Promise<T>;

export const RING_SECONDS = 60;
export const ACTIVE_SECONDS = 2 * 60 * 60;
/** A callee who joined and left within this long never really connected (a failed Accept), so it is not "answered". */
export const MIN_CONNECTED_MS = 5000;
/**
 * App 2.1.12 (NAT-069): a joined member not seen for this long counts as left. The app checks status every 15 s
 * while connected, so this is about four missed checks. The spec says about 60 s.
 */
export const PRESENCE_TIMEOUT_MS = 60_000;
/** How long a leave that arrived before its join is remembered (NAT-070). */
const EARLY_LEAVE_SECONDS = 120;
const earlyLeaveKey = (group: string, callId: string, memberId: string) => "white-glove:trip-call-left-early:" + group + ":" + callId + ":" + memberId;
/** The call stays in Redis this long after its expiry, so the ring's end can still be written to the chat history. */
const SETTLE_GRACE_SECONDS = 60 * 60;
/** The history marker for one call lives this long (a retry or a late second end never writes twice). */
const HISTORY_MARKER_SECONDS = 7 * 24 * 60 * 60;
const key = (group: string) => "white-glove:trip-call:" + group;
const loggedKey = (group: string, callId: string) => "white-glove:trip-call-logged:" + group + ":" + callId;
/** The trip's General chat list (the same key lib/trip-group-store.ts uses for the General channel). */
const generalChatKey = (group: string) => "white-glove:trip-group:" + group;

/** NAT-076: a ringing call ends once RING_SECONDS (60 s) have passed since ringStartedAt, even if expiresAt was extended. */
function ringHardCapped(call: StoredCall, now: number): boolean {
  return call.state === "ringing" && typeof call.ringStartedAt === "number" && now - call.ringStartedAt >= RING_SECONDS * 1000;
}

/**
 * Reads the open call. If it expired (either expiresAt <= now or the NAT-076 60 s hard ring cap elapsed),
 * finishes it via the existing expired/missed path and returns `expired` ONLY for the one caller that won the
 * atomic history marker — so the route sends the call-over push once with no duplicates.
 */
export async function readCallWithExpiry(cmd: Cmd, group: string, now = Date.now()): Promise<{ call: StoredCall | null; expired: StoredCall | null }> {
  const raw = await cmd<string | null>(["GET", key(group)]);
  if (!raw) return { call: null, expired: null };
  let call: StoredCall;
  try { call = JSON.parse(raw) as StoredCall; } catch { return { call: null, expired: null }; }
  if (call.expiresAt > now && !ringHardCapped(call, now)) return { call, expired: null };
  const first = await finishCall(cmd, group, call, now, "expired");
  return { call: null, expired: first ? call : null };
}

export async function readCall(cmd: Cmd, group: string, now = Date.now()): Promise<StoredCall | null> {
  return (await readCallWithExpiry(cmd, group, now)).call;
}
async function save(cmd: Cmd, group: string, call: StoredCall, now: number) {
  await cmd(["SET", key(group), JSON.stringify(call), "EX", Math.max(1, Math.ceil((call.expiresAt - now) / 1000)) + SETTLE_GRACE_SECONDS]);
}

export function viewFor(call: StoredCall | null, memberId: string): CallView | null {
  if (!call) return null;
  if (call.declined.includes(memberId) && !call.joined.includes(memberId)) return null;
  const incoming = call.startedBy !== memberId && !call.joined.includes(memberId);
  return { id: call.id, state: call.state, incoming, expiresAt: new Date(call.expiresAt).toISOString() };
}

/** Start a call, or return the trip's call that is already open (so a second "start" joins it). */
export async function startCall(cmd: Cmd, group: string, memberId: string, now = Date.now(), callerName = ""): Promise<{ call: StoredCall; created: boolean; expired?: StoredCall | null }> {
  const { call: open, expired } = await readCallWithExpiry(cmd, group, now);
  if (open) return { call: open, created: false };
  const call: StoredCall = { id: randomUUID(), startedBy: memberId, state: "ringing", ringStartedAt: now, joined: [], declined: [], expiresAt: now + RING_SECONDS * 1000, ...(callerName ? { startedByName: callerName.slice(0, 120) } : {}) };
  await save(cmd, group, call, now);
  return { call, created: true, ...(expired ? { expired } : {}) };
}

/**
 * Status check (app 2.1.12, NAT-069). A joined member's check refreshes their last-seen time. Joined members not
 * seen for PRESENCE_TIMEOUT_MS count as left, and the leave rules then apply (an answered call with at most one
 * member left ends). Also keeps a ringing call open for the caller, as extendRing does.
 * `over` is set when this check ended the call, so the route can send the call-over push.
 */
export async function statusWithPresence(cmd: Cmd, group: string, memberId: string, now = Date.now()): Promise<{ call: StoredCall | null; over: "cancelled" | "ended" | null }> {
  const { call, expired } = await readCallWithExpiry(cmd, group, now);
  if (!call) return expired ? { call: expired, over: expired.answeredAt ? "ended" : "cancelled" } : { call: null, over: null };
  let dirty = false;
  if (call.joined.includes(memberId)) {
    call.seen = { ...(call.seen ?? {}), [memberId]: now };
    dirty = true;
  }
  const stale = call.joined.filter((m) => m !== memberId && now - (call.seen?.[m] ?? now) > PRESENCE_TIMEOUT_MS);
  for (const m of stale) {
    if (!call.joined.includes(m)) continue;
    const left = leave(call, m, now);
    dirty = true;
    if (left === "finished") {
      const cancelled = call.state === "ringing" && !call.answeredAt;
      await finishCall(cmd, group, call, now, "over");
      return { call, over: cancelled ? "cancelled" : "ended" };
    }
  }
  if (call.state === "ringing" && call.startedBy === memberId) {
    call.expiresAt = Math.max(call.expiresAt, now + RING_SECONDS * 1000);
    dirty = true;
  }
  if (dirty) await save(cmd, group, call, now);
  return { call, over: null };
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

/**
 * joinCall, also saying whether this join turned a ringing call into an active one (vc112 "call over": answered).
 * Idempotent: joining again with the same callId returns the same call (the route mints a fresh token each time).
 */
export async function joinCallWithChange(cmd: Cmd, group: string, memberId: string, callId: string, now = Date.now()): Promise<{ call: StoredCall | null; answered: boolean; endedByEarlyLeave?: StoredCall; expired?: StoredCall | null }> {
  const { call, expired } = await readCallWithExpiry(cmd, group, now);
  if (!call || call.id !== callId) return { call: null, answered: false, ...(expired ? { expired } : {}) };
  // NAT-070: this member already hung up, and that leave arrived before this join. Do not put them back in.
  if (await cmd<string | null>(["GET", earlyLeaveKey(group, callId, memberId)])) {
    await cmd(["DEL", earlyLeaveKey(group, callId, memberId)]);
    if (!call.joined.includes(memberId)) {
      if (memberId === call.startedBy && !call.callerLeft) {
        // The caller hung up before joining: nobody is waiting, so the call is over unless someone answered.
        const others = call.joined.filter((m) => m !== memberId);
        call.callerLeft = true;
        if (others.length === 0 || (call.answeredAt && others.length <= 1)) {
          await finishCall(cmd, group, call, now, "over");
          return { call: null, answered: false, endedByEarlyLeave: call };
        }
      }
      return { call, answered: false };
    }
    const left = leave(call, memberId, now);
    if (left === "finished") {
      await finishCall(cmd, group, call, now, "over");
      return { call: null, answered: false, endedByEarlyLeave: call };
    }
    if (left === "changed") await save(cmd, group, call, now);
    return { call, answered: false };
  }
  const wasRinging = call.state === "ringing";
  if (!call.joined.includes(memberId)) {
    call.joined.push(memberId);
    if (memberId !== call.startedBy) {
      if (!call.answeredAt) call.answeredAt = now;
      delete call.answeredEnd;
    }
  }
  if (memberId === call.startedBy) delete call.callerLeft;
  call.seen = { ...(call.seen ?? {}), [memberId]: now };
  call.declined = call.declined.filter((m) => m !== memberId);
  const others = call.joined.filter((m) => m !== call.startedBy).length;
  if (others > 0 || call.joined.length >= 2) { call.state = "active"; call.expiresAt = now + ACTIVE_SECONDS * 1000; }
  await save(cmd, group, call, now);
  return { call, answered: wasRinging && call.state === "active" };
}

export async function joinCall(cmd: Cmd, group: string, memberId: string, callId: string, now = Date.now()): Promise<StoredCall | null> {
  return (await joinCallWithChange(cmd, group, memberId, callId, now)).call;
}

export async function declineCall(cmd: Cmd, group: string, memberId: string, callId: string, now = Date.now()): Promise<void> {
  await declineCallWithChange(cmd, group, memberId, callId, now);
}

/**
 * Records a decline. It affects only the person who declines, and it is idempotent: a repeat decline, the caller's
 * own decline, or a decline of a call that is gone or already answered changes nothing (`changed` false).
 * `declined` lists everyone who has declined this call. Someone who had joined and then declines
 * (a failed Accept) simply leaves, like "end". A decline never deletes the call: the route ends it, with the "declined"
 * history entry, only when everyone except the caller has declined (everyoneDeclined).
 */
export async function declineCallWithChange(cmd: Cmd, group: string, memberId: string, callId: string, now = Date.now()): Promise<{ changed: boolean; call: StoredCall | null; expired?: StoredCall | null }> {
  const { call, expired } = await readCallWithExpiry(cmd, group, now);
  if (!call || call.id !== callId || call.startedBy === memberId) return { changed: false, call, ...(expired ? { expired } : {}) };
  let changed = false;
  if (call.joined.includes(memberId)) {
    const left = leave(call, memberId, now);
    if (left === "finished") { await finishCall(cmd, group, call, now, "over"); return { changed: true, call }; }
    changed = left === "changed";
  }
  if (call.state === "ringing" && !call.declined.includes(memberId)) { call.declined.push(memberId); changed = true; }
  if (!changed) return { changed: false, call };
  await save(cmd, group, call, now);
  return { changed: true, call };
}

/**
 * Everyone on the trip except the caller has declined (vc112 "call over": declined), whoever the caller is:
 * when a traveler calls, that includes the organizer and every other traveler. Members are compared with the
 * same identity key the rest of the call code uses for identities (identityKey).
 */
export function everyoneDeclined(call: StoredCall, memberIds: string[]): boolean {
  const caller = identityKey(call.startedBy);
  const declined = new Set(call.declined.map(identityKey));
  const others = [...new Set(memberIds.map(identityKey))].filter((id) => id !== caller);
  return call.state === "ringing" && others.length > 0 && others.every((id) => declined.has(id));
}

/** Everyone rung declined: end the ring now and write the "declined" history entry (once). */
export async function endDeclinedCall(cmd: Cmd, group: string, call: StoredCall, now = Date.now()): Promise<void> {
  await finishCall(cmd, group, call, now, "declined");
}

/** Leave. Only the leaver goes; the call is deleted when nobody is left and it is not still ringing for the caller. */
export async function endCall(cmd: Cmd, group: string, memberId: string, callId: string, now = Date.now()): Promise<void> {
  await endCallWithChange(cmd, group, memberId, callId, now);
}

/**
 * Takes one member out of the call (mutates `call`). Returns:
 *  - "unchanged": they were not in it (a repeat end, or a callee who never joined): nothing to do;
 *  - "changed": the call goes on (others are still in it, or it rings again for the caller); save it;
 *  - "finished": nobody is left and nobody is still being waited for; delete it.
 * The caller leaving ends the call only when no one else is in it; otherwise the others keep it until the last one leaves.
 * A callee leaving keeps the call while the caller is still waiting (ringing again, at least RING_SECONDS more).
 */
function leave(call: StoredCall, memberId: string, now: number): "unchanged" | "changed" | "finished" {
  const wasIn = call.joined.includes(memberId);
  if (memberId === call.startedBy) {
    if (call.callerLeft && !wasIn) return "unchanged";
    call.callerLeft = true;
    call.joined = call.joined.filter((m) => m !== memberId);
    if (call.joined.length === 0) return "finished";
    // App 2.1.12 (NAT-069): the caller hung up on an answered call and only one person is left: end it for them too.
    if (answeredAndAlone(call, memberId, now)) return "finished";
    return "changed";
  }
  if (!wasIn) return "unchanged";
  call.joined = call.joined.filter((m) => m !== memberId);
  // App 2.1.12 (NAT-069): an answered call with at most one member left is over.
  if (answeredAndAlone(call, memberId, now)) return "finished";
  if (call.joined.some((m) => m !== call.startedBy)) return "changed";
  if (call.callerLeft) return "finished";
  // Only the caller is left (or has yet to join): the call rings again so others can still answer.
  call.state = "ringing";
  call.expiresAt = Math.max(call.expiresAt, now + RING_SECONDS * 1000);
  if (call.answeredAt) {
    if (now - call.answeredAt < MIN_CONNECTED_MS) delete call.answeredAt; // joined and left at once: never connected
    else call.answeredEnd = now;
  }
  return "changed";
}

/**
 * After `leaver` left: the call was answered and at most one member is still in it. A callee who joined and left
 * within MIN_CONNECTED_MS never really connected (a failed Accept), so that case keeps the older rule.
 */
function answeredAndAlone(call: StoredCall, leaver: string, now: number): boolean {
  if (!call.answeredAt || call.joined.length > 1) return false;
  if (leaver !== call.startedBy && now - call.answeredAt < MIN_CONNECTED_MS) return false;
  call.answeredEnd = call.answeredEnd ?? now;
  return true;
}

/**
 * endCall, also saying whether this ended the call for everyone, and how (vc112 "call over"):
 * "cancelled" when the caller stopped a call nobody had answered yet, "ended" otherwise.
 * A repeat end, an end for a member who is not in the call, or an end for an old callId changes nothing (`over` null).
 */
export async function endCallWithChange(cmd: Cmd, group: string, memberId: string, callId: string, now = Date.now()): Promise<{ over: "cancelled" | "ended" | null; call: StoredCall | null; expired?: StoredCall | null }> {
  const { call, expired } = await readCallWithExpiry(cmd, group, now);
  if (!call || call.id !== callId) return { over: null, call: null, ...(expired ? { expired } : {}) };
  // The caller of a ringing call ends it even before their own join is stored.
  const inCall = call.joined.includes(memberId) || (memberId === call.startedBy && !call.callerLeft);
  if (!inCall) {
    // NAT-070: the leave arrived before this member's join. Remember it so the late join does not put them back.
    await cmd(["SET", earlyLeaveKey(group, callId, memberId), "1", "EX", EARLY_LEAVE_SECONDS]).catch(() => undefined);
    return { over: null, call };
  }
  const cancelled = call.state === "ringing" && call.startedBy === memberId && !call.answeredAt;
  const left = leave(call, memberId, now);
  if (left === "unchanged") return { over: null, call };
  if (left === "finished") {
    await finishCall(cmd, group, call, now, "over");
    return { over: cancelled ? "cancelled" : "ended", call };
  }
  await save(cmd, group, call, now);
  return { over: null, call };
}

/* ---- call history in the trip chat (NAT-045) ------------------------------------------------------------------ */

export type CallHistoryEntry = { id: string; memberId: string; name: string; at: string; channel: "general"; kind: "call"; text: string; durationMs?: number };

/**
 * The one chat entry for a finished call: "ended:<seconds>" (with durationMs) when someone connected, "declined" when
 * everyone rung declined, "missed" when nobody answered before the ring ended or the caller cancelled. Its id is the
 * call's id (a UUID, so the chat's id checks accept it), which is also what makes the write once-only.
 */
/**
 * When a ringing call that ran out really ended: its expiresAt, or the NAT-076 hard cap (ringStartedAt + 60 s)
 * when a caller status check had moved expiresAt later. Never the moment a later read noticed the expiry.
 */
export function ringingEndAt(call: StoredCall): number {
  if (typeof call.ringStartedAt !== "number") return call.expiresAt;
  return Math.min(call.expiresAt, call.ringStartedAt + RING_SECONDS * 1000);
}

export function callHistoryEntry(call: StoredCall, how: "over" | "expired" | "declined", now: number): CallHistoryEntry {
  const endAt = how === "expired" ? (call.state === "active" ? Math.max(call.answeredAt ?? 0, call.expiresAt - ACTIVE_SECONDS * 1000) : ringingEndAt(call)) : now;
  const base = { id: call.id, memberId: call.startedBy, name: call.startedByName ?? "", at: new Date(endAt).toISOString(), channel: "general" as const, kind: "call" as const };
  if (how === "declined") return { ...base, text: "declined" };
  if (call.answeredAt) {
    const ms = Math.max(0, (call.answeredEnd ?? endAt) - call.answeredAt);
    return { ...base, text: "ended:" + Math.round(ms / 1000), durationMs: ms };
  }
  return { ...base, text: "missed" };
}

/**
 * Writes the call's history entry once. The marker and the chat append are one atomic step in Redis, so retries, a
 * second end or the expiry can never add a second entry. Not a chat message send: no push, nothing counts as unread
 * for the caller (the entry is the caller's own). Best effort: a failure never fails the call request.
 */
export async function writeCallHistory(cmd: Cmd, group: string, call: StoredCall, how: "over" | "expired" | "declined", now = Date.now()): Promise<boolean> {
  try {
    const entry = callHistoryEntry(call, how, now);
    const wrote = await cmd<number>(["EVAL",
      "if redis.call('SET',KEYS[2],'1','NX','EX',tonumber(ARGV[2])) then redis.call('RPUSH',KEYS[1],ARGV[1]); redis.call('LTRIM',KEYS[1],-500,-1); return 1 end; return 0",
      2, generalChatKey(group), loggedKey(group, call.id), JSON.stringify(entry), HISTORY_MARKER_SECONDS,
    ]);
    return Number(wrote) === 1;
  } catch { return false; }
}

/** The call is over for everyone: write its history entry (once), keep a short "last call" note for the caller, then delete it. */
async function finishCall(cmd: Cmd, group: string, call: StoredCall, now: number, how: "over" | "expired" | "declined"): Promise<boolean> {
  const first = await writeCallHistory(cmd, group, call, how, now);
  await writeLastCall(cmd, group, call, how, now);
  await cmd(["DEL", key(group)]);
  return first;
}

/* ---- why the call ended, for the caller's next status check (app 2.0.9) ------------------------------------------ */

/** How long after a call ends the caller's status check still answers with it. */
export const LAST_CALL_SECONDS = 60;
export type LastCallReason = "declined" | "missed" | "ended";
/** Extra field on the status reply; the `call` field stays null when there is no open call, so older apps are unaffected. */
export type LastCallView = { callId: string; reason: LastCallReason; endedAt: string };
type LastCallNote = LastCallView & { startedBy: string };
const lastKey = (group: string) => "white-glove:trip-call-last:" + group;

/** The same word the chat's history row uses: "declined", "ended" (someone answered) or "missed" (nobody did, or the caller cancelled). */
export function lastCallReason(call: StoredCall, how: "over" | "expired" | "declined", now: number): LastCallReason {
  const text = callHistoryEntry(call, how, now).text;
  return text === "declined" ? "declined" : text.startsWith("ended") ? "ended" : "missed";
}
async function writeLastCall(cmd: Cmd, group: string, call: StoredCall, how: "over" | "expired" | "declined", now: number) {
  try {
    const note: LastCallNote = { callId: call.id, reason: lastCallReason(call, how, now), endedAt: new Date(now).toISOString(), startedBy: call.startedBy };
    await cmd(["SET", lastKey(group), JSON.stringify(note), "EX", LAST_CALL_SECONDS]);
  } catch { /* best effort: the call itself is already over */ }
}
/** The call that just ended, for the member who started it, for LAST_CALL_SECONDS after it ended; otherwise null. */
export async function readLastCall(cmd: Cmd, group: string, memberId: string, now = Date.now()): Promise<LastCallView | null> {
  try {
    const raw = await cmd<string | null>(["GET", lastKey(group)]);
    if (!raw) return null;
    const note = JSON.parse(raw) as LastCallNote;
    if (note.startedBy !== memberId) return null;
    if (now - Date.parse(note.endedAt) > LAST_CALL_SECONDS * 1000) return null;
    return { callId: note.callId, reason: note.reason, endedAt: note.endedAt };
  } catch { return null; }
}

export const roomName = (group: string, callId: string) => "wgi-" + group.slice(0, 40) + "-" + callId;
