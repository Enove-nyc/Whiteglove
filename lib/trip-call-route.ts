import { after, NextRequest, NextResponse } from "next/server";
import { liveKitConfig, mintLiveKitToken } from "@/lib/livekit-token";
import { notifyTripCallPush } from "@/lib/fcm-notify";
import { rateLimit } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/secure-access";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { groupKey } from "@/lib/trip-group-identity";
import { rcmd } from "@/lib/traveler-identity";
import { declineCall, endCall, extendRing, joinCall, roomName, startCall, viewFor, type Cmd } from "@/lib/trip-call-store";


/**
 * App 2.0.4 / trip page: in-trip voice calls (LiveKit Cloud, free Build plan).
 * POST { code, action: "status" | "start" | "join" | "decline" | "end", callId? }
 * Only a signed-in member of THIS trip (the same resolveTripGroupAccess check as the trip chat) gets an answer;
 * a LiveKit token is only ever issued on "join", for that trip's room, audio only.
 * No LIVEKIT_* env -> 503 { code: "calls_unavailable" } and the app/site say "Calls aren't available yet".
 */
function reply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}
const ACTIONS = ["status", "start", "join", "decline", "end"] as const;
type Action = (typeof ACTIONS)[number];

export async function handleTripCall(request: NextRequest, deps: { cmd?: Cmd; env?: Record<string, string | undefined> } = {}) {
  if (!sameOrigin(request)) return reply({ error: "Please open your trip again." }, 403);
  let body: { code?: unknown; action?: unknown; callId?: unknown };
  try { body = JSON.parse((await request.text()).slice(0, 2000)); } catch { return reply({ error: "That request could not be read." }, 400); }
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(code)) return reply({ error: "That trip code is not active." }, 404);
  const action = body.action as Action;
  if (!ACTIONS.includes(action)) return reply({ error: "Choose a call action." }, 400);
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
    if (action === "status") return reply({ ok: true, call: viewFor(await extendRing(cmd, member.group, member.id), member.id) });
    if (action === "start") {
      const { call, created } = await startCall(cmd, member.group, member.id);
      if (created) {
        // Keep the Worker alive until the ring push is sent (after() hands it to the request's waitUntil), like the chat push in lib/trip-group-post.ts.
        const ring = () => notifyTripCallPush({ group: member.group, callerId: member.id, callerName: member.name, shareId: code, callId: call.id, expiresAt: new Date(call.expiresAt).toISOString() }).catch(() => undefined);
        try { after(ring); } catch { void ring(); }
      }
      return reply({ ok: true, call: viewFor(call, member.id) });
    }
    if (action === "join") {
      const call = await joinCall(cmd, member.group, member.id, callId!);
      if (!call) return reply({ error: "This call is no longer available.", code: "call_gone" }, 409);
      const minted = await mintLiveKitToken(config, { room: roomName(member.group, call.id), identity: member.id, name: member.name || "Traveler" });
      return reply({ ok: true, call: viewFor(call, member.id), connection: { url: config.url, token: minted.token, expiresAt: minted.expiresAt } });
    }
    if (action === "decline") { await declineCall(cmd, member.group, member.id, callId!); return reply({ ok: true, call: null }); }
    await endCall(cmd, member.group, member.id, callId!);
    return reply({ ok: true, call: null });
  } catch {
    return reply({ error: "Calls are unavailable right now.", code: "calls_unavailable" }, 503);
  }
}
