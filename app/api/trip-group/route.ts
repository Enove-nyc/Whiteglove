import { after as afterResponse, NextRequest, NextResponse } from "next/server";
import { accountCookieName, getCurrentAccountSummary, getOwnedTripChatAccess, getSharedTraveler, notifyFamilyChat } from "@/lib/account-store";
import { sameOrigin } from "@/lib/secure-access";
import { rateLimit } from "@/lib/rate-limit";
import { familyChatMember, groupKey } from "@/lib/trip-group-identity";
import { createTripChannel, newestTripGroupMessage, pollTripGroup, readTripChannels, readTripGroup, removeTripChannel, reportFamilyChat, sendTripGroup, tripHasChannel } from "@/lib/trip-group-store";

import { cleanChannelLabel, isTripChatChannel } from "@/lib/trip-chat-channels";

export const dynamic = "force-dynamic";
function reply(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" } });
}
// POST reads keep the trip credential out of request URLs and access logs.
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return reply({ error: "Please open your trip again." }, 403);
  const raw = await request.text();
  if (raw.length > 6000) return reply({ error: "That message is too long." }, 413);
  let body: { code?: unknown; action?: unknown; name?: unknown; text?: unknown; channel?: unknown; after?: unknown; messageId?: unknown; reportKind?: unknown; label?: unknown };
  try { body = JSON.parse(raw); } catch { return reply({ error: "That request could not be read." }, 400); }
  if (!body || typeof body !== "object") return reply({ error: "Open a trip first." }, 400);
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(code)) return reply({ error: "That trip code is not active." }, 404);
  const action = body.action;
  if (action !== "join" && action !== "read" && action !== "send" && action !== "peek" && action !== "report" && action !== "channels" && action !== "add-channel" && action !== "remove-channel") return reply({ error: "Choose a chat action." }, 400);
  const channel = body.channel ?? "general";
  if (!isTripChatChannel(channel)) return reply({ error: "Choose a chat channel." }, 400);
  const after = body.after;
  if (after !== undefined && (typeof after !== "string" || !/^[a-f0-9-]{36}$/.test(after))) return reply({ error: "Reload the conversation." }, 400);
  const rateKey = groupKey(code);
  const writes = action === "add-channel" || action === "remove-channel";
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limited = await rateLimit(`trip-group:${action}:${rateKey}:${groupKey(ip)}`, { limit: action === "report" ? 5 : writes ? 10 : action === "send" ? 40 : 120, windowSeconds: 60 });
  if (!limited.ok) return reply({ error: "Please wait a moment before trying again." }, 429);
  // Always resolve against the live trip. Revoking sharing closes chat too;
  // a stale cookie, raw trip id, or guessed neighboring id grants no access.
  // Authentication and authorization do not depend on the host, brand,
  // client-provided name or browser-specific cookies.
  const account = await getCurrentAccountSummary(request.cookies.get(accountCookieName())?.value);
  if (!account) return reply({ error: "Sign in with the email that received your personal trip invitation." }, 401);
  const invite = await getSharedTraveler(code, account.email);
  const personalInvite = invite?.privateInvite ? invite : null;
  const owned = personalInvite ? null : await getOwnedTripChatAccess(code, account.email);
  const family = personalInvite ?? owned;
  if (!family) return reply({ error: "Your personal trip invitation is not active. Ask the organizer for your own invitation." }, 404);

  // The organizer and all invitees share one conversation; each individual
  // keeps the same member ID on new devices, sign-ins and replacement links.
  const member = familyChatMember(
    family.ownerEmail, family.tripId, account.email,
    family.ownerEmail === account.email ? account.name || "Trip organizer" : personalInvite?.traveler.name || account.name || "Traveler"
  );
  const group = member.group;
  if (action === "join") return reply({ member: { id: member.id, name: member.name } });
  const who = { id: member.id, name: member.name };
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
      const message = await newestTripGroupMessage(group);
      return reply({ newestId: message?.id, mine: message?.memberId === member.id });
    }
    if (action === "channels") return reply({ channels: await readTripChannels(group), member: who });
    if (action === "add-channel") {
      const label = cleanChannelLabel(body.label);
      if (!label) return reply({ error: "Name the channel in up to 40 characters." }, 400);
      const result = await createTripChannel(member, label);
      return "error" in result ? reply({ error: result.error }, 409) : reply({ ...result, member: who });
    }
    if (action === "remove-channel") {
      const result = await removeTripChannel(member, channel);
      return "error" in result ? reply({ error: result.error }, 403) : reply({ ...result, member: who });
    }
    if (action === "send") {
      // A message only goes to a channel this trip really has.
      if (!(await tripHasChannel(group, channel))) return reply({ error: "That channel was removed.", channelGone: true }, 404);
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text || text.length > 2000) return reply({ error: "Write a message of up to 2,000 characters." }, 400);
      const messages = await sendTripGroup(member, text, channel);
      afterResponse(() => notifyFamilyChat(family.ownerEmail, family.tripId, account.email).catch(() => undefined));
      return reply({ messages, member: { id: member.id, name: member.name } });
    }
    const messages = after ? await pollTripGroup(group, channel, after as string) : await readTripGroup(group, channel);
    return reply({ ...(messages === null ? { unchanged: true } : { messages }), member: { id: member.id, name: member.name } });
  } catch { return reply({ error: "Could not reach the trip chat. Please try again." }, 503); }
}
