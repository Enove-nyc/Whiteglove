import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { familyChatMember } from "@/lib/trip-group-identity";
import { normalizeId } from "@/lib/account-core";
import { createAiLink, readAiLink, revokeAiLink } from "@/lib/ai-link-store";
import { forgetTripAiToken, readTripAiToken, rememberTripAiToken } from "@/lib/app-feature-store";
import type { TripRouteRequest } from "@/lib/trip-route-request";

export const dynamic = "force-dynamic";

const aiTokenCache = new Map<string, string>();
const CODE_RE = /^[A-Za-z0-9_-]{6,128}$/;

function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}

function isOwner(access: Extract<Awaited<ReturnType<typeof resolveTripGroupAccess>>, { ok: true }>) {
  if (access.senderEmail !== "" && normalizeId(access.senderEmail) === normalizeId(access.family.ownerEmail)) return true;
  const ownerId = familyChatMember(access.family.ownerEmail, access.family.tripId, access.family.ownerEmail, "Trip organizer").id;
  return access.member.id === ownerId;
}

function linkUrl(request: Request, token: string) {
  return new URL("/api/ai/trip?token=" + encodeURIComponent(token), request.url).toString();
}

async function currentToken(ownerEmail: string, tripId: string) {
  const memo = ownerEmail + "\n" + tripId;
  const cached = aiTokenCache.get(memo);
  if (cached) return cached;
  const token = await readTripAiToken(ownerEmail, tripId);
  if (!token) return null;
  const record = await readAiLink(token);
  if (!record) {
    await forgetTripAiToken(ownerEmail, tripId);
    return null;
  }
  aiTokenCache.set(memo, token);
  return token;
}

/** GET /api/trip-group/ai-link?code= → {url} or {link:null}. Owner only. */
export async function GET(request: TripRouteRequest) {
  const code = (new URL(request.url).searchParams.get("code") ?? "").trim();
  if (!CODE_RE.test(code)) return reply({ error: "That trip code is not active.", code: "not_found" }, 404);
  const access = await resolveTripGroupAccess(request, code, { names: false });
  if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  if (!isOwner(access)) return reply({ error: "Only the trip owner can manage this link.", code: "forbidden" }, 403);
  const token = await currentToken(access.family.ownerEmail, access.family.tripId);
  if (!token) return reply({ link: null });
  return reply({ url: linkUrl(request, token) });
}

/** POST /api/trip-group/ai-link {code, action:"create"|"revoke"} */
export async function POST(request: TripRouteRequest) {
  const body = await request.json().catch(() => null) as { code?: string; action?: string } | null;
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  const action = body?.action;
  if (!CODE_RE.test(code)) return reply({ error: "That trip code is not active.", code: "not_found" }, 404);
  if (action !== "create" && action !== "revoke") return reply({ error: "Choose create or revoke.", code: "bad_request" }, 400);
  const access = await resolveTripGroupAccess(request, code, { names: false });
  if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  if (!isOwner(access)) return reply({ error: "Only the trip owner can manage this link.", code: "forbidden" }, 403);
  const owner = access.family.ownerEmail;
  const tripId = access.family.tripId;
  if (action === "revoke") {
    const token = await readTripAiToken(owner, tripId);
    if (token) await revokeAiLink(owner, token);
    await forgetTripAiToken(owner, tripId);
    aiTokenCache.delete(owner + "\n" + tripId);
    return reply({ link: null });
  }
  const existing = await currentToken(owner, tripId);
  if (existing) return reply({ url: linkUrl(request, existing) });
  const token = await createAiLink(owner, tripId);
  await rememberTripAiToken(owner, tripId, token);
  aiTokenCache.set(owner + "\n" + tripId, token);
  return reply({ url: linkUrl(request, token) }, 201);
}
