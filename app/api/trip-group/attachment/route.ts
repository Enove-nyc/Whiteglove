import { NextRequest, NextResponse } from "next/server";
import { readClientMessageId } from "@/lib/chat-media";
import { blobMediaActive, deleteMedia, diskMediaActive, putChatMediaStream } from "@/lib/media";
import { rateLimit } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/secure-access";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { groupKey } from "@/lib/trip-group-identity";
import { postTripGroupMessage } from "@/lib/trip-group-post";
import { findClientMessage, tripHasChannel } from "@/lib/trip-group-store";
import { isTripChatChannel } from "@/lib/trip-chat-channels";

export const dynamic = "force-dynamic";

const LIMIT = 2 * 1024 * 1024;
const ALLOWED = new Set([
  "image/jpeg", "image/png", "image/webp",
  "video/mp4", "video/webm", "video/quicktime",
  "application/pdf",
  "text/plain",
]);

function reply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}

function fileName(value: string | null): string {
  if (!value) return "attachment";
  let name = value;
  try { name = decodeURIComponent(value); } catch { /* keep raw */ }
  name = name.replace(/[\u0000-\u001f\u007f/\\]/g, " ").replace(/\s+/g, " ").trim();
  return (name || "attachment").slice(0, 120);
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return reply({ error: "Please open your trip again." }, 403);
  const code = (request.headers.get("x-wgi-share") ?? "").trim();
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(code)) return reply({ error: "That trip code is not active." }, 404);
  const channel = (request.headers.get("x-wgi-channel") ?? "general").trim() || "general";
  if (!isTripChatChannel(channel)) return reply({ error: "Choose a chat channel." }, 400);
  const contentType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED.has(contentType)) return reply({ error: "That file type cannot be sent.", code: "media_type" }, 415);
  const lengthHeader = request.headers.get("content-length");
  const length = lengthHeader === null ? NaN : Number(lengthHeader);
  if (!Number.isInteger(length) || length <= 0) return reply({ error: "Send the file with its size (Content-Length).", code: "length_required" }, 411);
  if (length > LIMIT) return reply({ error: "That file is too large (2 MB at most).", code: "media_too_large" }, 413);
  if (!(blobMediaActive() || diskMediaActive())) return reply({ error: "Sending files needs the private store connected.", code: "media_unavailable" }, 503);
  if (!request.body) return reply({ error: "The file was empty.", code: "media_type" }, 415);

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const flood = await rateLimit(`trip-group:attachment:${groupKey(code)}:${groupKey(ip)}`, { limit: 40, windowSeconds: 60 });
  if (!flood.ok) return reply({ error: "Please wait a moment before trying again.", code: "rate_limited" }, 429);

  try {
    const access = await resolveTripGroupAccess(request, code);
    if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
    const group = access.member.group;
    if (!(await tripHasChannel(group, channel))) return reply({ error: "That channel was removed.", channelGone: true }, 404);
    const clientMessageId = readClientMessageId(request.headers.get("x-wgi-client-id") ?? request.headers.get("x-wgi-client-message-id"));
    if (clientMessageId) {
      const prior = await findClientMessage(group, access.member.id, clientMessageId);
      if (prior) return reply({ id: prior.id, mediaId: (prior as { mediaId?: string }).mediaId ?? "", name: fileName(request.headers.get("x-wgi-name")), bytes: length, contentType, duplicate: true }, 201);
    }
    const mediaId = await putChatMediaStream(contentType, request.body, length, { kind: "trip-group", group });
    if (!mediaId) return reply({ error: "The file could not be saved. Nothing was sent; please try again.", code: "media_unavailable" }, 503);
    const name = fileName(request.headers.get("x-wgi-name"));
    const kind = contentType.startsWith("image/") ? "image" : contentType.startsWith("video/") ? "video" : "file";
    const posted = await postTripGroupMessage(access, code, channel, { text: name, kind, mediaId, name, bytes: length, contentType }, clientMessageId);
    if (posted.duplicate) await deleteMedia(mediaId).catch(() => undefined);
    const messageId = posted.messageId ?? posted.messages?.at(-1)?.id ?? "";
    return reply({ id: messageId, mediaId, name, bytes: length, contentType }, 201);
  } catch {
    return reply({ error: "Could not reach the trip chat. Nothing was sent; please try again.", code: "media_unavailable" }, 503);
  }
}
