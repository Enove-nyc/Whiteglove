export const CALL_UNAVAILABLE = "Calls are unavailable right now.";
export const RING_MS = 45_000;
const ACTIVE_MS = 45 * 60_000;
const TERMINAL_MS = 60_000;
export const CALL_ACTIONS = ["status", "start", "join", "decline", "end"] as const;
export type CallAction = typeof CALL_ACTIONS[number];
export type CallState = "ringing" | "active" | "ended" | "declined";
export type CallRecord = {
  id: string;
  caller: string;
  answerer?: string;
  declinedBy?: string[];
  state: Exclude<CallState, "declined">;
  startedAt: number;
  expiresAt: number;
};
export type PublicCall = { id: string; state: CallState; incoming: boolean; expiresAt: string };
type Transition = { call: CallRecord | null; write?: CallRecord; created?: boolean; decline?: boolean; join?: boolean; ended?: boolean; conflict?: boolean };

function participant(call: CallRecord, member: string) {
  return call.caller === member || call.answerer === member;
}

export function callView(call: CallRecord | null, member: string, declined = false): PublicCall | null {
  if (!call) return null;
  if (call.state !== "ringing" && !participant(call, member)) return null;
  if (call.declinedBy?.includes(member) && !declined) return null;
  return { id: call.id, state: declined ? "declined" : call.state, incoming: call.caller !== member,
    expiresAt: new Date(call.expiresAt).toISOString() };
}

/** Pure state machine. The storage adapter applies writes with compare-and-set. */
export function transitionCall(old: CallRecord | null, actor: string, action: CallAction, callId: string, now: number, newId: string): Transition {
  const call = old && old.expiresAt > now ? old : null;
  if (action === "status") return { call };
  if (action === "start") {
    if (call && call.state !== "ended") {
      return call.caller === actor ? { call } : { call, conflict: true };
    }
    const record: CallRecord = { id: newId, caller: actor, state: "ringing", startedAt: now, expiresAt: now + RING_MS };
    return { call: record, write: record, created: true };
  }
  if (!call || call.id !== callId) return { call: null, conflict: true };
  if (action === "decline") {
    if (call.state !== "ringing" || call.caller === actor) return { call, conflict: true };
    const declined = call.declinedBy ?? [];
    if (declined.includes(actor)) return { call, decline: true };
    if (declined.length >= 100) return { call, conflict: true };
    const record = { ...call, declinedBy: [...declined, actor] };
    return { call: record, write: record, decline: true };
  }
  if (action === "end") {
    if (!participant(call, actor)) return { call: null, conflict: true };
    if (call.state === "ended") return { call };
    const record = { ...call, state: "ended" as const, expiresAt: now + TERMINAL_MS };
    return { call: record, write: record, ended: true };
  }
  if (call.state === "ended" || call.declinedBy?.includes(actor)) return { call, conflict: true };
  if (call.caller === actor || call.answerer === actor) return { call, join: true };
  if (call.state === "active") return { call: null, conflict: true };
  const record = { ...call, answerer: actor, state: "active" as const, expiresAt: now + ACTIVE_MS };
  return { call: record, write: record, join: true };
}
