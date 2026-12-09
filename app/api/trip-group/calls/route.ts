import { NextRequest, NextResponse } from "next/server";
import { keepAlive } from "@/lib/keep-alive";
import { rateLimit } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/secure-access";
import { callConnection, closeCallMedia, readCallConfig } from "@/lib/trip-call-livekit";
import { CALL_ACTIONS, CALL_UNAVAILABLE, callView, type CallAction } from "@/lib/trip-call-policy";
import { runTripCall } from "@/lib/trip-call-store";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { groupKey } from "@/lib/trip-group-identity";
import { notifyTripCallPush } from "@/lib/fcm-notify";

export const dynamic = "force-dynamic";
function reply(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", Vary: "Authorization, Cookie", ...headers } });
}
const unavailable = () => reply({ ok: false, error: CALL_UNAVAILABLE, code: "calls_unavailable" }, 503);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function readCallBody(request: Request) {
  const max = 2048;
  if (!request.body || Number(request.headers.get("content-length") ?? 0) > max) return null;
  const body = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0, text = "";
  try {
    for (;;) {
      const read = await body.read();
      if (read.done) break;
      size += read.value.byteLength;
      if (size > max) { void body.cancel().catch(() => undefined); return null; }
      text += decoder.decode(read.value, { stream: true });
    }
    const parsed: unknown = JSON.parse(text + decoder.decode());
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch { return null; }
}

export async function POST(request: NextRequest) {
  const cfg = readCallConfig();
  if (!cfg) return unavailable();
  if (!sameOrigin(request)) return reply({ ok: false, error: "Open your trip again.", code: "forbidden" }, 403);
  if (!/^application\/json(?:\s*;|\s*$)/i.test(request.headers.get("content-type") ?? "")) return reply({ ok: false, error: "That request could not be read.", code: "bad_request" }, 400);
  const body = await readCallBody(request);
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  const action = body?.action as CallAction;
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(code) || !CALL_ACTIONS.includes(action))
    return reply({ ok: false, error: "Open a trip first.", code: "bad_request" }, 400);
  const callId = typeof body?.callId === "string" ? body.callId : "";
  if (action !== "start" && action !== "status" && !uuid.test(callId))
    return reply({ ok: false, error: "Open the call again.", code: "bad_request" }, 400);

  try {
    // Coarse pre-auth throttle, then verified membership and a distributed
    // per-member limit protecting media grants and the group from ring spam.
    const ip = request.headers.get("cf-connecting-ip") || "unknown";
    const edge = await rateLimit("trip-call:edge:" + groupKey(ip), { limit: 180, windowSeconds: 60 });
    if (!edge.ok) return reply({ ok: false, error: "Wait a moment and try again.", code: "rate_limited" }, 429, { "Retry-After": String(edge.retryAfter) });
    const access = await resolveTripGroupAccess(request, code, { names: false });
    if (!access.ok) return reply({ ok: false, error: access.error, code: access.code ?? (access.status === 401 ? "unauthorized" : "forbidden") }, access.status);

    const member = access.member.id;
    const group = access.member.group;
    const limit = action === "start" ? 3 : action === "status" ? 60 : 12;
    const limited = await rateLimit("trip-call:" + action + ":" + group + ":" + member, { limit, windowSeconds: 60 });
    if (!limited.ok) return reply({ ok: false, error: "Wait a moment and try again.", code: "rate_limited" }, 429, { "Retry-After": String(limited.retryAfter) });
    if ((action === "start" || action === "join") && limited.store !== "upstash") return unavailable();
    if (action === "start") {
      const groupLimit = await rateLimit("trip-call:start-group:" + group, { limit: 5, windowSeconds: 300 });
      if (!groupLimit.ok) return reply({ ok: false, error: "Wait a moment and try again.", code: "rate_limited" }, 429, { "Retry-After": String(groupLimit.retryAfter) });
      if (groupLimit.store !== "upstash") return unavailable();
    }

    // Timestamp before the state read: a concurrent hang-up must revoke
    // any grant whose request began before that hang-up.
    const grantTime = Date.now();
    const result = await runTripCall(group, member, action, callId);
    const call = callView(result.call, member, result.decline);
    if (result.conflict) return reply({ ok: false, error: "This call is no longer available.", code: "call_conflict", call }, 409);
    if (result.created && result.call) {
      const record = result.call;
      await keepAlive(() => notifyTripCallPush({ group, senderId: member, callId: record.id, expiresAt: record.expiresAt }).catch(() => undefined));
    }
    if (result.ended && result.call) {
      const record = result.call;
      await keepAlive(async () => {
        const ok = await closeCallMedia(cfg, record.id, record.answerer ? [record.caller, record.answerer] : [record.caller]).catch(() => false);
        if (!ok) console.warn("[trip-call] Media server did not confirm call closure.");
      });
    }
    if (!result.join || !result.call) return reply({ ok: true, call });
    // Only this already-authorized device receives its short-lived token.
    return reply({ ok: true, call, connection: await callConnection(cfg, result.call.id, member, result.call.expiresAt, grantTime) });
  } catch { return unavailable(); }
}
