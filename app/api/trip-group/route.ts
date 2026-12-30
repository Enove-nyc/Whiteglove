const markedReads = new Map<string, string>();
import type { TripRouteRequest } from "@/lib/trip-route-request";
import { decodedBase64Size, readClientMessageId, readDurationMs, splitChatDataUrl, TRIP_CHAT_IMAGE_BYTES, TRIP_CHAT_CAPTION_CHARS, TRIP_CHAT_MEDIA_PER_HOUR, tripChatMediaKind } from "@/lib/chat-media";
import { postTripGroupMessage } from "@/lib/trip-group-post";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { sameOrigin } from "@/lib/secure-access";
import { getAccountData } from "@/lib/account-core";
import { rateLimit } from "@/lib/rate-limit";
import { familyChatMember, groupKey } from "@/lib/trip-group-identity";
import { createTripChannel, findClientMessage, newestTripGroupMessage, pollTripGroup, readTripChannels, readTripGroup, removeTripChannel, renameTripChannel, reportFamilyChat, tripHasChannel, voteTripPoll, unreadCounts, markChannelRead, setMessagePin, pinnedMessageIds, linkMessageItem, type TripGroupContent } from "@/lib/trip-group-store";

import { cleanChannelLabel, isTripChatChannel } from "@/lib/trip-chat-channels";
import { wantsCallEntries, withoutCallEntries } from "@/lib/trip-chat-call-entries";
import { itemRefForTrip } from "@/lib/chat-item-ref";

export const dynamic = "force-dynamic";

async function channelLayoutFor(ownerEmail: string, tripId: string): Promise<"general" | "legacy"> {
  const data = await getAccountData(ownerEmail);
  const trips = (data as { trips?: Array<{ id: string; channelLayout?: "general" | "legacy" }> }).trips ?? [];
  const trip = trips.find((item) => item.id === tripId);
  return trip?.channelLayout === "general" ? "general" : "legacy";
}


/** The largest JSON body a send may be: a 2 MB photo as base64, plus room. (Voice notes use the raw upload.) */
const MAX_MEDIA_BODY = Math.ceil((TRIP_CHAT_IMAGE_BYTES * 4) / 3) + 64 * 1024;

function mediaError(error: string, code: "media_too_large" | "media_type" | "media_unavailable" | "rate_limited", status: number) {
  return reply({ error, code }, status);
}

/**
 * Check, rate-limit and store one chat photo or voice note. Sizes are the
 * DECODED bytes. The file is stored private to this trip's chat (scope =
 * the chat group), so /api/media serves it only to the chat's members.
 */
async function storeTripChatMedia(dataUrl: string, group: string, memberId: string): Promise<
  { kind: "image" | "audio"; mediaId: string } |
  { error: string; code: "media_too_large" | "media_type" | "media_unavailable" | "rate_limited"; status: number }
> {
  const parsed = splitChatDataUrl(dataUrl);
  const policy = parsed ? tripChatMediaKind(parsed.contentType) : null;
  if (!parsed || !policy) return { error: "Use a JPG, PNG or WEBP picture, or a voice note.", code: "media_type", status: 400 };
  // Voice notes are never base64-decoded here: they go to the raw upload,
  // POST /api/trip-group/media, which streams the bytes straight to R2.
  if (policy.kind === "audio") return { error: "Send voice notes as a raw upload to /api/trip-group/media.", code: "media_type", status: 400 };
  const { blobMediaActive, diskMediaActive, putChatMedia } = await import("@/lib/media");
  const available = blobMediaActive() || diskMediaActive();
  if (!available) return { error: "Sending photos and voice notes needs the private store connected.", code: "media_unavailable", status: 503 };
  const size = decodedBase64Size(parsed.base64);
  if (size > policy.limit) {
    return { error: "That picture is too large (2 MB at most).", code: "media_too_large", status: 413 };
  }
  const hourly = await rateLimit(`trip-group:media:${policy.kind}:${group}:${memberId}`, { limit: TRIP_CHAT_MEDIA_PER_HOUR[policy.kind], windowSeconds: 3600 });
  if (!hourly.ok) return { error: "That's a lot of photos. Please wait a little before sending more.", code: "rate_limited", status: 429 };
  const bytes = new Uint8Array(Buffer.from(parsed.base64, "base64"));
  if (bytes.length === 0 || bytes.length > policy.limit) return { error: "That file could not be read.", code: "media_type", status: 400 };
  const mediaId = await putChatMedia(policy.contentType, bytes, { kind: "trip-group", group });
  if (!mediaId) return { error: "The file could not be saved. Please try again.", code: "media_unavailable", status: 503 };
  return { kind: policy.kind, mediaId };
}
function reply(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}
// POST reads keep the trip credential out of request URLs and access logs.
export async function POST(request: TripRouteRequest) {
  if (!sameOrigin(request)) return reply({ error: "Please open your trip again." }, 403);
  // A photo or voice note arrives as a base64 data URL inside the JSON, so a
  // send may be up to ~11 MB; everything else stays under the old 6,000.
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_MEDIA_BODY) return mediaError("That file is too large to send.", "media_too_large", 413);
  const raw = await request.text();
  if (raw.length > MAX_MEDIA_BODY) return mediaError("That file is too large to send.", "media_too_large", 413);
  if (raw.length > 6000 && !raw.includes('"dataUrl"')) return reply({ error: "That message is too long." }, 413);
  let body: { code?: unknown; action?: unknown; name?: unknown; text?: unknown; channel?: unknown; channelId?: unknown; after?: unknown; messageId?: unknown; reportKind?: unknown; label?: unknown; dataUrl?: unknown; durationMs?: unknown; clientMessageId?: unknown; itemRef?: unknown };
  try { body = JSON.parse(raw); } catch { return reply({ error: "That request could not be read." }, 400); }
  if (!body || typeof body !== "object") return reply({ error: "Open a trip first." }, 400);
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(code)) return reply({ error: "That trip code is not active." }, 404);
  const action = body.action;
  if (action !== "join" && action !== "read" && action !== "send" && action !== "peek" && action !== "report" && action !== "channels" && action !== "add-channel" && action !== "rename-channel" && action !== "remove-channel" && action !== "poll-create" && action !== "poll-vote" && action !== "pin" && action !== "unpin" && action !== "link-item" && action !== "unread") return reply({ error: "Choose a chat action." }, 400);
  const channel = (action === "rename-channel" ? (body.channelId ?? body.channel) : body.channel) ?? "general";
  if (!isTripChatChannel(channel)) return reply({ error: "Choose a chat channel." }, 400);
  const after = body.after;
  if (after !== undefined && (typeof after !== "string" || !/^[a-f0-9-]{36}$/.test(after))) return reply({ error: "Reload the conversation." }, 400);
  const rateKey = groupKey(code);
  const writes = action === "add-channel" || action === "rename-channel" || action === "remove-channel";
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limited = await rateLimit(`trip-group:${action}:${rateKey}:${groupKey(ip)}`, { limit: action === "report" ? 5 : writes ? 10 : action === "send" ? 40 : 120, windowSeconds: 60 });
  if (!limited.ok) return reply({ error: "Please wait a moment before trying again.", code: "rate_limited" }, 429);
  // Always resolve against the live trip. Revoking sharing closes chat too;
  // a stale cookie, raw trip id, or guessed neighboring id grants no access.
  // Authentication and authorization do not depend on the host, brand,
  // client-provided name or browser-specific cookies.
  // Who is asking: the website account (as before), or — with personal codes
  // on — a code holder's door cookie or an app's bearer token. A code holder
  // has full chat access on their own trip (owner, 7 Dec 2026).
  const access = await resolveTripGroupAccess(request, code);
  if (!access.ok) return reply({ error: access.error, ...(access.code ? { code: access.code } : {}) }, access.status);
  const { nameMap } = access;
  const member = access.member;
  const group = member.group;
  if (action === "join") return reply({ member: { id: member.id, name: member.name } });
  const who = { id: member.id, name: member.name };
  // Call-history entries (kind "call", written by the call code) go only to clients that draw them: the app from 2.0.6, or X-WGI-Call-Entries: 1.
  const showCalls = wantsCallEntries(request.headers);
  const visible = <T extends { kind?: string }>(list: T[]) => (showCalls ? list : withoutCallEntries(list as never) as T[]);
  try {
    if (action === "report") {
      if (typeof body.messageId !== "string" || !/^[a-f0-9-]{36}$/.test(body.messageId) ||
          (body.reportKind !== "message" && body.reportKind !== "traveler")) {
        return reply({ error: "Choose a message from the family trip chat." }, 400);
      }
      const saved = await reportFamilyChat(group, channel, member.id, body.messageId, body.reportKind);
      return saved ? reply({ reported: true }) : reply({ error: "That message is no longer available to report." }, 404);
    }
    if (action === "peek") {
      const message = await newestTripGroupMessage(group, !showCalls);
      return reply({ newestId: message?.id, mine: message?.memberId === member.id });
    }
    if (action === "channels") {
      const layout = await channelLayoutFor(access.family.ownerEmail, access.family.tripId);
      return reply({ channels: await readTripChannels(group, layout), layout, member: who });
    }
    if (action === "add-channel") {
      const label = cleanChannelLabel(body.label);
      if (!label) return reply({ error: "Name the channel in up to 40 characters." }, 400);
      const layout = await channelLayoutFor(access.family.ownerEmail, access.family.tripId);
      const result = await createTripChannel(member, label, layout);
      return "error" in result ? reply({ error: result.error }, 409) : reply({ ...result, member: who });
    }
    if (action === "rename-channel") {
      const label = cleanChannelLabel(body.label);
      if (!label) return reply({ error: "Name the channel in up to 40 characters." }, 400);
      const isOrganizer = familyChatMember(access.family.ownerEmail, access.family.tripId, access.family.ownerEmail, "").id === member.id;
      const result = await renameTripChannel(member, channel, label, isOrganizer);
      return "error" in result ? reply({ error: result.error }, result.status) : reply({ ...result, member: who });
    }
    if (action === "remove-channel") {
      const isOwner = familyChatMember(access.family.ownerEmail, access.family.tripId, access.family.ownerEmail, "").id === member.id;
      const result = await removeTripChannel(member, channel, isOwner);
      return "error" in result ? reply({ error: result.error }, 403) : reply({ ...result, member: who });
    }

    if (action === "poll-create") {
      if (!(await tripHasChannel(group, channel))) return reply({ error: "That channel was removed.", channelGone: true }, 404);
      const question = typeof (body as { question?: unknown }).question === "string" ? (body as { question: string }).question.trim() : "";
      const optionsIn = (body as { options?: unknown }).options;
      const multiple = (body as { multiple?: unknown }).multiple === true;
      if (!question || question.length > 200 || !Array.isArray(optionsIn) || optionsIn.length < 2 || optionsIn.length > 6) return reply({ error: "Write a question and 2 to 6 options." }, 400);
      const options = optionsIn.map((option) => typeof option === "string" ? option.trim() : "");
      if (options.some((option) => !option || option.length > 80)) return reply({ error: "Each option can be up to 80 characters." }, 400);
      const pollId = `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`;
      const posted = await postTripGroupMessage(access, code, channel, {
        text: question,
        kind: "poll",
        pollId,
        question,
        multiple,
        closed: false,
        options: options.map((text) => ({ text, votes: 0, voters: [] })),
      });
      return reply({ ...posted, pollId, messages: visible(posted.messages) }, 201);
    }
    if (action === "poll-vote") {
      const pollId = typeof (body as { pollId?: unknown }).pollId === "string" ? (body as { pollId: string }).pollId : "";
      const option = (body as { option?: unknown }).option;
      if (!pollId || typeof option !== "number" || !Number.isInteger(option)) return reply({ error: "Choose a poll option." }, 400);
      const voted = await voteTripPoll(group, channel, pollId, option, who);
      if (!voted) return reply({ error: "That poll is no longer available." }, 404);
      return reply({ message: voted, member: who });
    }

    if (action === "unread") {
      const layout = await channelLayoutFor(access.family.ownerEmail, access.family.tripId);
      const channels = (await readTripChannels(group, layout)).map((item) => item.id);
      const unread = await unreadCounts(group, member.id, channels);
      return reply({ unread, total: unread.reduce((sum, item) => sum + item.count, 0), member: who });
    }
    if (action === "pin" || action === "unpin") {
      const messageId = typeof body.messageId === "string" ? body.messageId : "";
      const ok = await setMessagePin(group, channel, messageId, action === "pin");
      return ok ? reply({ ok: true, messageId, pinned: action === "pin" }) : reply({ error: "That message is no longer available." }, 404);
    }
    if (action === "link-item") {
      const messageId = typeof body.messageId === "string" ? body.messageId : "";
      const itemKind = (body as { itemKind?: unknown }).itemKind;
      const itemId = typeof (body as { itemId?: unknown }).itemId === "string" ? (body as { itemId: string }).itemId : "";
      if (itemKind !== "activity" && itemKind !== "flight" && itemKind !== "stay" || !itemId) return reply({ error: "Choose an itinerary item." }, 400);
      const linked = await linkMessageItem(group, channel, messageId, { kind: itemKind, id: itemId, title: itemId });
      return linked ? reply({ message: linked, member: who }) : reply({ error: "That message is no longer available." }, 404);
    }
    const pinnedItem = action === "send" ? await itemRefForTrip(access.family.ownerEmail, access.family.tripId, code, body.itemRef) : undefined;
    if (action === "send") {
      // A message only goes to a channel this trip really has.
      if (!(await tripHasChannel(group, channel))) return reply({ error: "That channel was removed.", channelGone: true }, 404);
      const clientMessageId = readClientMessageId(body.clientMessageId);
      // A retried send (the app lost the reply) returns what was posted the
      // first time — checked before any file is decoded or stored again.
      if (clientMessageId) {
        const prior = await findClientMessage(group, member.id, clientMessageId);
        if (prior) {
          const messages = visible(await readTripGroup(group, prior.channel));
          return reply({ messages, member: who, names: nameMap, duplicate: true, messageId: prior.id });
        }
      }
      const kind = (body as { kind?: unknown }).kind;
      if (kind === "location" || kind === "contact") {
        let content: TripGroupContent;
        if (kind === "location") {
          const lat = (body as { lat?: unknown }).lat;
          const lng = (body as { lng?: unknown }).lng;
          if (typeof lat !== "number" || typeof lng !== "number" || lat < -90 || lat > 90 || lng < -180 || lng > 180) return reply({ error: "Send a location with a latitude and longitude." }, 400);
          content = { text: "Location", kind: "location", lat, lng };
        } else {
          const name = typeof (body as { name?: unknown }).name === "string" ? (body as { name: string }).name.trim() : "";
          const phone = typeof (body as { phone?: unknown }).phone === "string" ? (body as { phone: string }).phone.trim().slice(0, 40) : "";
          if (!name || name.length > 120) return reply({ error: "Send a contact name." }, 400);
          content = { text: name, kind: "contact", ...(phone ? { phone } : {}) };
        }
        const posted = await postTripGroupMessage(access, code, channel, pinnedItem ? { ...content, itemRef: pinnedItem } : content, clientMessageId);
        return reply({ ...posted, ...(pinnedItem ? { itemRef: pinnedItem } : {}), messages: visible(posted.messages) });
      }
      const dataUrl = typeof body.dataUrl === "string" ? body.dataUrl : "";
      let content: TripGroupContent;
      if (dataUrl) {
        const media = await storeTripChatMedia(dataUrl, group, member.id);
        if ("error" in media) return mediaError(media.error, media.code, media.status);
        const caption = typeof body.text === "string" ? body.text.trim().slice(0, TRIP_CHAT_CAPTION_CHARS) : "";
        const durationMs = media.kind === "audio" ? readDurationMs(body.durationMs) : undefined;
        content = { text: caption, kind: media.kind, mediaId: media.mediaId, ...(durationMs ? { durationMs } : {}) };
      } else {
        const text = typeof body.text === "string" ? body.text.trim() : "";
        if (!text || text.length > 2000) return reply({ error: "Write a message of up to 2,000 characters." }, 400);
        content = { text };
      }
      const posted = await postTripGroupMessage(access, code, channel, pinnedItem ? { ...content, itemRef: pinnedItem } : content, clientMessageId);
      return reply({ ...posted, ...(pinnedItem ? { itemRef: pinnedItem } : {}), messages: visible(posted.messages) });
    }
    let messages = after ? await pollTripGroup(group, channel, after as string) : await readTripGroup(group, channel);
    if (messages) {
      const pins = await pinnedMessageIds(group, channel);
      messages = messages.map((message) => pins.has(message.id) ? { ...message, pinned: true } : message);
      const newest = messages[messages.length - 1]?.id;
      if (newest) {
        const markKey = group + "\n" + member.id + "\n" + channel;
        if (markedReads.get(markKey) !== newest) {
          await markChannelRead(group, member.id, channel, newest);
          if (markedReads.size > 200) markedReads.clear();
          markedReads.set(markKey, newest);
        }
      }
    }
    if (messages && !showCalls) {
      messages = visible(messages);
      // The only newer rows were call-history entries this client does not draw: nothing changed for it.
      if (after && (messages[messages.length - 1]?.id ?? "") === after) messages = null;
    }
    return reply({ ...(messages === null ? { unchanged: true } : { messages, names: nameMap }), member: { id: member.id, name: member.name } });
  } catch { return reply({ error: "Could not reach the trip chat. Please try again." }, 503); }
}
