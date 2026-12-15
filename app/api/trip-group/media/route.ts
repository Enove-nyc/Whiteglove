import { NextRequest, NextResponse } from "next/server";
import { readClientMessageId, readDurationMs, TRIP_CHAT_CAPTION_CHARS, TRIP_CHAT_MEDIA_PER_HOUR, tripChatMediaKind } from "@/lib/chat-media";
import { audioUploadsAvailable, blobMediaActive, deleteMedia, diskMediaActive, putChatMediaStream } from "@/lib/media";
import { rateLimit } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/secure-access";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { groupKey } from "@/lib/trip-group-identity";
import { postTripGroupMessage } from "@/lib/trip-group-post";
import { findClientMessage, readTripGroup, tripHasChannel } from "@/lib/trip-group-store";
import { isTripChatChannel } from "@/lib/trip-chat-channels";
import { wantsCallEntries, withoutCallEntries } from "@/lib/trip-chat-call-entries";

export const dynamic = "force-dynamic";

/**
 * POST /api/trip-group/media — a photo or voice note as the RAW request body.
 *
 * The bytes are never base64-decoded, parsed or buffered on R2: the size and
 * type are checked from the headers BEFORE the body is read, and the body is
 * streamed straight into R2 (lib/media.ts putChatMediaStream). This is the
 * path for every voice note, and the preferred one for photos.
 *
 * Headers:
 *   Content-Type     image/jpeg | image/png | image/webp |
 *                    audio/mp4 | audio/webm | audio/mpeg | audio/ogg
 *                    (audio/aac, audio/x-m4a → stored as audio/mp4; parameters
 *                    such as ;codecs=opus are ignored)
 *   Content-Length   required; photos ≤ 2 MB, voice notes ≤ 2 MB
 *   X-WGI-Trip       the trip's share id (the same `code` the chat uses)
 *   X-WGI-Channel    optional, default "general"
 *   X-WGI-Client-Message-Id  optional, 6–80 of [A-Za-z0-9._:-]; a repeat posts nothing
 *   X-WGI-Duration-Ms        voice notes: whole ms, clamped to 0–120000
 *   X-WGI-Caption    optional, percent-encoded UTF-8, ≤ 200 characters
 *   Authorization: Bearer <token>  (app) — or the website cookie / door cookie
 *
 * 200 {messages, member, names} exactly as a text send (plus duplicate: true,
 * messageId on a repeat). Errors {error, code}: 400 media_type · 411
 * length_required · 413 media_too_large · 429 rate_limited · 503
 * media_unavailable · 401/403/404/410 sign-in or membership, as the chat.
 */
function reply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return reply({ error: "Please open your trip again." }, 403);
  const code = (request.headers.get("x-wgi-trip") ?? "").trim();
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(code)) return reply({ error: "That trip code is not active." }, 404);
  const channel = (request.headers.get("x-wgi-channel") ?? "general").trim() || "general";
  if (!isTripChatChannel(channel)) return reply({ error: "Choose a chat channel." }, 400);

  // Type and size from the headers, before a single body byte is read.
  const declaredType = (request.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  const policy = tripChatMediaKind(declaredType);
  if (!policy) return reply({ error: "Use a JPG, PNG or WEBP picture, or a voice note (M4A, WEBM, MP3 or OGG).", code: "media_type" }, 400);
  const lengthHeader = request.headers.get("content-length");
  const length = lengthHeader === null ? NaN : Number(lengthHeader);
  if (!Number.isInteger(length) || length <= 0) return reply({ error: "Send the file with its size (Content-Length).", code: "length_required" }, 411);
  if (length > policy.limit) {
    return reply({ error: policy.kind === "audio" ? "That voice note is too long to send (2 MB at most)." : "That picture is too large (2 MB at most).", code: "media_too_large" }, 413);
  }
  const available = policy.kind === "audio" ? audioUploadsAvailable() : blobMediaActive() || diskMediaActive();
  if (!available) return reply({ error: "Sending photos and voice notes needs the private store connected.", code: "media_unavailable" }, 503);
  if (!request.body) return reply({ error: "The file was empty.", code: "media_type" }, 400);

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const flood = await rateLimit(`trip-group:send:${groupKey(code)}:${groupKey(ip)}`, { limit: 40, windowSeconds: 60 });
  if (!flood.ok) return reply({ error: "Please wait a moment before trying again.", code: "rate_limited" }, 429);

  try {
    const access = await resolveTripGroupAccess(request, code);
    if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
    const { member } = access;
    const group = member.group;
    if (!(await tripHasChannel(group, channel))) return reply({ error: "That channel was removed.", channelGone: true }, 404);

    const clientMessageId = readClientMessageId(request.headers.get("x-wgi-client-message-id"));
    if (clientMessageId) {
      const prior = await findClientMessage(group, member.id, clientMessageId);
      if (prior) {
        return reply({ messages: showCalls(request) ? await readTripGroup(group, prior.channel) : withoutCallEntries(await readTripGroup(group, prior.channel)), member: { id: member.id, name: member.name }, names: access.nameMap, duplicate: true, messageId: prior.id });
      }
    }
    const hourly = await rateLimit(`trip-group:media:${policy.kind}:${group}:${member.id}`, { limit: TRIP_CHAT_MEDIA_PER_HOUR[policy.kind], windowSeconds: 3600 });
    if (!hourly.ok) {
      return reply({ error: policy.kind === "audio" ? "That's a lot of voice notes. Please wait a little before sending more." : "That's a lot of photos. Please wait a little before sending more.", code: "rate_limited" }, 429);
    }

    const mediaId = await putChatMediaStream(policy.contentType, request.body, length, { kind: "trip-group", group });
    if (!mediaId) return reply({ error: "The file could not be saved. Nothing was sent; please try again.", code: "media_unavailable" }, 503);

    let caption = "";
    try { caption = decodeURIComponent(request.headers.get("x-wgi-caption") ?? "").trim().slice(0, TRIP_CHAT_CAPTION_CHARS); } catch { caption = ""; }
    const durationMs = policy.kind === "audio" ? readDurationMs(request.headers.get("x-wgi-duration-ms")) : undefined;
    const posted = await postTripGroupMessage(access, code, channel, { text: caption, kind: policy.kind, mediaId, ...(durationMs ? { durationMs } : {}) }, clientMessageId);
    // Two copies of one send raced and the other won: this file is not in any message.
    if (posted.duplicate) await deleteMedia(mediaId).catch(() => undefined);
    return reply(showCalls(request) ? posted : { ...posted, messages: withoutCallEntries(posted.messages) });
  } catch {
    return reply({ error: "Could not reach the trip chat. Nothing was sent; please try again.", code: "media_unavailable" }, 503);
  }
}

/** Call-history entries (kind "call") only go to clients that draw them (lib/trip-chat-call-entries.ts). */
const showCalls = (request: NextRequest) => wantsCallEntries(request.headers);
