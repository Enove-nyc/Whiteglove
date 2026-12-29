/**
 * Posting one trip-group message and telling everyone else — shared by the
 * JSON send (POST /api/trip-group) and the raw media upload
 * (POST /api/trip-group/media), so both post, de-duplicate and notify the
 * same way.
 */
import { backgroundWaitUntil } from "@/lib/background-work";
import type { TripGroupAccess } from "@/lib/trip-group-access";
import { sendTripGroupMessage, type TripGroupContent } from "@/lib/trip-group-store";
import type { TripChatChannel } from "@/lib/trip-chat-channels";

type Granted = Extract<TripGroupAccess, { ok: true }>;

export async function postTripGroupMessage(access: Granted, code: string, channel: TripChatChannel, content: TripGroupContent, clientMessageId?: string) {
  const { member, family, senderEmail, nameMap } = access;
  const sent = await sendTripGroupMessage(member, content, channel, clientMessageId);
  if (!sent.duplicate) {
    // A push failure (or no request scope, in tests) must never fail a sent message.
    try {
      const push = async () => {
        await (await import("@/lib/family-chat-notify")).notifyFamilyChat(family.ownerEmail, family.tripId, senderEmail, channel).catch(() => undefined);
        await (await import("@/lib/fcm-notify")).notifyTripChatPush({ group: member.group, senderId: member.id, senderName: member.name, shareId: code, channel, message: { id: sent.message.id, text: sent.message.text, ...(sent.message.kind === "image" || sent.message.kind === "audio" ? { kind: sent.message.kind } : {}) } }).catch(() => undefined);
      };
      const waitUntil = backgroundWaitUntil();
      if (waitUntil) waitUntil(push());
      // next/server only inside Next (never on the Worker's light path): loaded on demand.
      else void import("next/server").then(({ after }) => { try { after(push); } catch { void push(); } }, () => { void push(); });
    } catch { /* no push this time */ }
  }
  return {
    messages: sent.messages, messageId: sent.message.id, member: { id: member.id, name: member.name }, names: nameMap,
    ...(sent.duplicate ? { duplicate: true, messageId: sent.message.id } : {}),
  };
}
