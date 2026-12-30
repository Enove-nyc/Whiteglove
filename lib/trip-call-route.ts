import type { TripRouteRequest } from "@/lib/trip-route-request";
import { backgroundWaitUntil } from "@/lib/background-work";
import { liveKitConfig, mintLiveKitToken } from "@/lib/livekit-token";
import type { CallOverState } from "@/lib/fcm-notify";
import { rateLimit } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/secure-access";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { identityKey } from "@/lib/identity";
import { groupKey } from "@/lib/trip-group-identity";
import { rcmd } from "@/lib/traveler-identity";
import { declineCallWithChange, endCallWithChange, endDeclinedCall, everyoneDeclined, joinCallWithChange, readLastCall, roomName, startCall, statusWithPresence, viewFor, type Cmd, type StoredCall } from "@/lib/trip-call-store";


/**
 * App 2.0.4 / trip page: in-trip voice calls (LiveKit Cloud, free Build plan).
 * POST { code, action: "status" | "start" | "join" | "decline" | "end", callId? }
 * Only a signed-in member of THIS trip (the same resolveTripGroupAccess check as the trip chat) gets an answer;
 * a LiveKit token is only ever issued on "join", for that trip's room, audio only.
 * No LIVEKIT_* env -> 503 { code: "calls_unavailable" } and the app/site say "Calls aren't available yet".
 */
function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}
/**
 * The trip's active members (the identity roster: the organizer and every traveler), as identity keys, to tell when
 * everyone except the caller has declined. Removed (revoked) and merged rows cannot decline, so they do not count.
 */
async function rosterMemberIds(group: string): Promise<string[]> {
  const flat = await rcmd<string[] | null>(["HGETALL", "white-glove:ti:members:" + group]).catch(() => null);
  const ids: string[] = [];
  if (!Array.isArray(flat)) return ids;
  for (let i = 0; i + 1 < flat.length; i += 2) {
    try {
      const m = JSON.parse(flat[i + 1]) as { status?: string };
      if (m.status && m.status !== "active") continue;
    } catch { /* an unreadable row still counts, as before */ }
    ids.push(identityKey(flat[i]));
  }
  return ids;
}


/**
 * NAT-073: the organizer can never be the target of a per-person or targeted call.
 * `to` holds member ids or traveler ids. True when any of them is the organizer.
 */
async function targetsOrganizer(group: string, to: unknown): Promise<boolean> {
  if (!Array.isArray(to) || !to.length) return false;
  const wanted = to.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 128);
  if (wanted.some((x) => x === "organizer")) return true;
  const [membersRaw, byTravelerRaw] = await Promise.all([
    rcmd<string[] | null>(["HGETALL", "white-glove:ti:members:" + group]).catch(() => null),
    rcmd<string[] | null>(["HGETALL", "white-glove:ti:by-traveler:" + group]).catch(() => null),
  ]);
  const organizers = new Set<string>();
  const members = new Map<string, { role?: string; travelerId?: string | null }>();
  if (Array.isArray(membersRaw)) {
    for (let i = 0; i + 1 < membersRaw.length; i += 2) {
      try {
        const m = JSON.parse(membersRaw[i + 1]) as { role?: string; travelerId?: string | null };
        members.set(membersRaw[i], m);
        if (m.role === "organizer") organizers.add(membersRaw[i]);
      } catch { /* skip */ }
    }
  }
  if (Array.isArray(byTravelerRaw)) {
    for (let i = 0; i + 1 < byTravelerRaw.length; i += 2) {
      if (organizers.has(byTravelerRaw[i + 1])) organizers.add(byTravelerRaw[i]);
    }
  }
  return wanted.some((x) => organizers.has(x));
}

const ACTIONS = ["status", "start", "join", "decline", "end"] as const;
type Action = (typeof ACTIONS)[number];

export async function handleTripCall(request: TripRouteRequest, deps: { cmd?: Cmd; env?: Record<string, string | undefined> } = {}) {
  if (!sameOrigin(request)) return reply({ error: "Please open your trip again." }, 403);
  let body: { code?: unknown; action?: unknown; callId?: unknown; to?: unknown };
  try { body = JSON.parse((await request.text()).slice(0, 2000)); } catch { return reply({ error: "That request could not be read." }, 400); }
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  const action = body.action as Action;
  if (!ACTIONS.includes(action)) return reply({ error: "Choose a call action." }, 400);
  if ((code === "sample" || code === "demo" || code === "preview" || code === "12345678") && action === "status") {
    return reply({ ok: true, active: null, calls: [] }, 200);
  }
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(code)) return reply({ error: "That trip code is not active." }, 404);
  const callId = typeof body.callId === "string" && /^[a-f0-9-]{36}$/.test(body.callId) ? body.callId : undefined;
  if (action !== "status" && action !== "start" && !callId) return reply({ error: "Choose a call." }, 400);
  const config = liveKitConfig(deps.env ?? process.env);
  if (!config) return reply({ error: "Calls aren't available yet.", code: "calls_unavailable" }, 503);
  const access = await resolveTripGroupAccess(request, code);
  if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  const member = access.member;
  const limited = await rateLimit("trip-call:" + action + ":" + groupKey(code) + ":" + member.id, { limit: action === "status" ? 30 : 10, windowSeconds: 60 });
  if (!limited.ok) return reply({ error: "Please wait a moment before trying again.", code: "rate_limited" }, 429);
  const cmd: Cmd = deps.cmd ?? (rcmd as Cmd);
  try {
    // The caller checking the status keeps a ringing call open (about 90 seconds from this check).
    if (action === "status") {
      const checked = await statusWithPresence(cmd, member.group, member.id);
      // Presence timeout ended the call: tell the other phones, as a leave does.
      if (checked.over && checked.call) callOver(member.group, member.id, code, checked.call, checked.over);
      const view = viewFor(checked.over ? null : checked.call, member.id);
      // App 2.0.9: with no open call, tell the caller how their last call ended (for about a minute). `call` stays null, so older apps read it as "no call".
      const lastCall = view ? null : await readLastCall(cmd, member.group, member.id);
      return reply({ ok: true, call: view, ...(lastCall ? { lastCall } : {}) });
    }
    if (action === "start") {
      if (await targetsOrganizer(member.group, body.to)) {
        return reply({ error: "The trip organizer can't be called with a per-person call.", code: "organizer_not_callable" }, 400);
      }
      const { call, created, expired } = await startCall(cmd, member.group, member.id, Date.now(), member.name);
      if (expired) callOver(member.group, member.id, code, expired, expired.answeredAt ? "ended" : "cancelled");
      if (created) {
        // Keep the Worker alive until the ring push is sent (after() hands it to the request's waitUntil), like the chat push in lib/trip-group-post.ts.
        const ring = async () => (await import("@/lib/fcm-notify")).notifyTripCallPush({ group: member.group, callerId: member.id, callerName: member.name, shareId: code, callId: call.id, expiresAt: new Date(call.expiresAt).toISOString() }).catch(() => undefined);
        keepAlive(ring);
      }
      return reply({ ok: true, call: viewFor(call, member.id) });
    }
    if (action === "join") {
      const { call, answered, endedByEarlyLeave, expired } = await joinCallWithChange(cmd, member.group, member.id, callId!);
      if (expired) callOver(member.group, member.id, code, expired, expired.answeredAt ? "ended" : "cancelled");
      if (endedByEarlyLeave) {
        callOver(member.group, member.id, code, endedByEarlyLeave, endedByEarlyLeave.answeredAt ? "ended" : "cancelled");
        // The join came after this member's own hang-up: nothing to connect, and not an error.
        return reply({ ok: true, call: null });
      }
      if (!call) return reply({ error: "This call is no longer available.", code: "call_gone" }, 409);
      if (answered) callOver(member.group, member.id, code, call, "answered");
      const minted = await mintLiveKitToken(config, { room: roomName(member.group, call.id), identity: member.id, name: member.name || "Traveler" });
      return reply({ ok: true, call: viewFor(call, member.id), connection: { url: config.url, token: minted.token, expiresAt: minted.expiresAt } });
    }
    if (action === "decline") {
      // Idempotent: a repeat decline, or a decline of a call that is gone, answers the same success and sends nothing.
      const { changed, call, expired } = await declineCallWithChange(cmd, member.group, member.id, callId!);
      if (expired) callOver(member.group, member.id, code, expired, expired.answeredAt ? "ended" : "cancelled");
      // Everyone rung has declined: the ring ends now (history entry "declined", once) and the other phones stop ringing.
      if (changed && call && everyoneDeclined(call, await rosterMemberIds(member.group))) {
        await endDeclinedCall(cmd, member.group, call);
        callOver(member.group, member.id, code, call, "declined");
      }
      return reply({ ok: true, call: null });
    }
    const ended = await endCallWithChange(cmd, member.group, member.id, callId!);
    if (ended.expired) callOver(member.group, member.id, code, ended.expired, ended.expired.answeredAt ? "ended" : "cancelled");
    if (ended.over && ended.call) callOver(member.group, member.id, code, ended.call, ended.over);
    return reply({ ok: true, call: null });
  } catch {
    return reply({ error: "Calls are unavailable right now.", code: "calls_unavailable" }, 503);
  }
}

/** Runs push work after the answer: the Worker's waitUntil outside Next, otherwise Next's after(). */
function keepAlive(task: () => Promise<unknown>) {
  const waitUntil = backgroundWaitUntil();
  if (waitUntil) { waitUntil(task()); return; }
  // next/server only inside Next (never on the Worker's light path): loaded on demand.
  void import("next/server").then(({ after }) => { try { after(task); } catch { void task(); } }, () => { void task(); });
}

/** vc112: tell the other members' phones the call is over, kept alive with after() like the ring push. */
function callOver(group: string, actorId: string, shareId: string, call: StoredCall, callState: CallOverState) {
  const send = async () => (await import("@/lib/fcm-notify")).notifyTripCallOverPush({ group, actorId, shareId, callId: call.id, callState, expiresAt: new Date(call.expiresAt).toISOString() }).catch(() => undefined);
  keepAlive(send);
}
