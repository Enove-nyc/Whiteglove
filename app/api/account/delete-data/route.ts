import { NextRequest, NextResponse } from "next/server";
import { accountChatTrips, accountCookieName, deleteAccount, getCurrentAccountSummary } from "@/lib/account-store";
import { familyChatMember } from "@/lib/trip-group-identity";
import { deleteSupportMessages, supportIdsFor } from "@/lib/support-store";
import { forgetMemberTokens } from "@/lib/fcm-notify";
import { hmacHex, safeEqual } from "@/lib/identity-crypto";
import { deleteMedia } from "@/lib/media";
import { rateLimit } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/secure-access";
import { bearerOf, revokeFamiliesOf, travelerCodesEnabled, verifyAccessToken } from "@/lib/traveler-identity";
import { resolveTripGroupAccess } from "@/lib/trip-group-access";
import { countMemberMessages, deleteMemberMessages } from "@/lib/trip-group-store";
import { deletePacking } from "@/lib/packing-checklist-store";
import { deleteWalletOwner, memberWalletOwner } from "@/lib/account-wallet-store";

export const dynamic = "force-dynamic";

/**
 * POST /api/account/delete-data — a traveler deletes their own data from our
 * servers (Play data safety, need 7). TWO STEPS, never one:
 *
 *  1. {"step":"preview", "code"?, "scope"?}  →  200 {willDelete, confirmToken, expiresAt}
 *     Nothing is deleted. `willDelete` lists exactly what step 2 removes.
 *  2. {"step":"confirm", "confirmToken", "confirm":"DELETE", "code"?, "scope"?}
 *     → 200 {deleted}. The token is good for 10 minutes, only for the same
 *     person, trip and scope it was issued for.
 *
 * Who: the app's Bearer token (one traveler on one trip), or the website's
 * account cookie (same-origin): every trip the account planned or was
 * invited to by email, plus `code` (a trip share id) for a personal-code trip.
 * scope "chat" (default for Bearer): that traveler's trip-group messages in
 * every channel, the photos and voice notes in them (files in R2 too), the
 * phone push tokens, and every sign-in of theirs on that trip is ended.
 * Either scope also deletes the contact-support messages this person sent
 * (from that trip sign-in or the account) and their photos.
 * scope "everything" (default for the cookie): the same, plus the website
 * sign-in account and everything stored on it (a Bearer from an email
 * sign-in reaches that account too; a personal-code sign-in has none).
 *
 * Also deleted: that traveler's packing ticks on each of those trips, and the
 * Wallet files kept for them on the trip (a personal-code traveler's files).
 * When the website account is deleted, the Wallet files kept on that account
 * are deleted too.
 *
 * Not deleted: messages other people wrote; the organizer's itinerary (it is
 * the organizer's record, and they remove a traveler from it).
 */

const CONFIRM_TTL_MS = 10 * 60 * 1000;
const NO_STORE = { "Cache-Control": "private, no-store", Vary: "Authorization, Cookie" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

type Subject = {
  /** Stable text the confirm token is bound to. */
  key: string;
  /** Each trip chat this person is a member of (one for a Bearer). */
  chats: { group: string; memberId: string }[];
  accountEmail: string | null;
  via: "bearer" | "cookie";
};

async function confirmTokenFor(subject: Subject, scope: string, expiresAt: number): Promise<string> {
  const mac = await hmacHex("delete-data", `${subject.key}|${scope}|${expiresAt}`);
  return `${expiresAt}.${mac}`;
}

async function confirmTokenValid(token: unknown, subject: Subject, scope: string): Promise<boolean> {
  if (typeof token !== "string") return false;
  const [exp, mac] = token.split(".");
  const expiresAt = Number(exp);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now() || !mac) return false;
  return safeEqual(mac, (await confirmTokenFor(subject, scope, expiresAt)).split(".")[1]);
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown> = {};
  try {
    const text = await request.text();
    if (text.length > 4096) return json({ error: "That request could not be read." }, 400);
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    return json({ error: "That request could not be read." }, 400);
  }
  const step = body.step;
  if (step !== "preview" && step !== "confirm") return json({ error: "Ask for a preview first, then confirm.", code: "bad_step" }, 400);
  const code = typeof body.code === "string" && /^[A-Za-z0-9_-]{12,128}$/.test(body.code) ? body.code : "";

  // Who is asking.
  let subject: Subject;
  if (bearerOf(request)) {
    if (!travelerCodesEnabled()) return json({ error: "Sign in again." }, 401);
    const verified = await verifyAccessToken(bearerOf(request)).catch(() => null);
    if (!verified?.ok) return json({ error: "Sign in again." }, 401);
    const t = verified.value;
    subject = { key: `b:${t.group}:${t.participantId}`, chats: [{ group: t.group, memberId: t.participantId }], accountEmail: t.accountEmail, via: "bearer" };
  } else {
    if (!sameOrigin(request)) return json({ error: "Please open your account again." }, 403);
    const account = await getCurrentAccountSummary(request.cookies.get(accountCookieName())?.value);
    if (!account) return json({ error: "Please sign in." }, 401);
    // The trips this account planned or was invited to by email, plus the trip
    // named by `code` (a personal-code door this browser holds).
    const chats = new Map<string, { group: string; memberId: string }>();
    for (const trip of await accountChatTrips(account.email).catch(() => [])) {
      const m = familyChatMember(trip.ownerEmail, trip.tripId, account.email, "");
      chats.set(`${m.group}:${m.id}`, { group: m.group, memberId: m.id });
    }
    if (code) {
      const access = await resolveTripGroupAccess(request, code, { names: false });
      if (access.ok) chats.set(`${access.member.group}:${access.member.id}`, { group: access.member.group, memberId: access.member.id });
    }
    const list = [...chats.values()];
    subject = { key: `c:${account.email}:${code || "-"}:${list.length}`, chats: list, accountEmail: account.email, via: "cookie" };
  }
  const scope = body.scope === "chat" || body.scope === "everything" ? body.scope : subject.via === "bearer" ? "chat" : "everything";
  if (scope === "chat" && !subject.chats.length) return json({ error: "Open the trip whose chat data you want deleted.", code: "no_trip" }, 400);

  const limited = await rateLimit(`delete-data:${subject.key}`, { limit: 10, windowSeconds: 3600 });
  if (!limited.ok) return json({ error: "Please wait a moment before trying again.", code: "rate_limited" }, 429);

  const includesAccount = scope === "everything" && Boolean(subject.accountEmail);

  if (step === "preview") {
    let counts = { messages: 0, media: 0 };
    for (const c of subject.chats) {
      const n = await countMemberMessages(c.group, c.memberId).catch(() => ({ messages: 0, media: 0 }));
      counts = { messages: counts.messages + n.messages, media: counts.media + n.media };
    }
    const supportMessages = await countSupport(subject).catch(() => 0);
    const expiresAt = Date.now() + CONFIRM_TTL_MS;
    return json({
      willDelete: {
        chatMessages: counts.messages,
        photosAndVoiceNotes: counts.media,
        trips: subject.chats.length,
        pushTokens: subject.chats.length > 0,
        tripSignIns: subject.chats.length > 0,
        supportMessages,
        account: includesAccount,
      },
      scope,
      confirmToken: await confirmTokenFor(subject, scope, expiresAt),
      expiresAt: new Date(expiresAt).toISOString(),
      confirmWith: { step: "confirm", confirm: "DELETE" },
    });
  }

  if (body.confirm !== "DELETE") return json({ error: "Type DELETE to confirm.", code: "confirm_required" }, 400);
  if (!(await confirmTokenValid(body.confirmToken, subject, scope))) {
    return json({ error: "That confirmation has expired. Ask for a new preview.", code: "confirm_expired" }, 400);
  }

  const deleted = { chatMessages: 0, photosAndVoiceNotes: 0, pushTokens: 0, tripSignIns: 0, supportMessages: 0, packingLists: 0, walletFiles: 0, account: false };
  try {
    for (const { group, memberId } of subject.chats) {
      const removed = await deleteMemberMessages(group, memberId);
      deleted.chatMessages += removed.removed;
      for (const id of removed.mediaIds) await deleteMedia(id);
      deleted.photosAndVoiceNotes += removed.mediaIds.length;
      deleted.pushTokens += await forgetMemberTokens(group, memberId).catch(() => 0);
      deleted.tripSignIns += await revokeFamiliesOf(group, memberId, "deleted").catch(() => 0);
      if (await deletePacking(group, memberId)) deleted.packingLists += 1;
      deleted.walletFiles += await deleteWalletOwner(memberWalletOwner(group, memberId));
    }
    // Contact-support messages this person sent (either scope), and their photos.
    for (const who of supportSubjects(subject)) {
      const support = await deleteSupportMessages(who);
      deleted.supportMessages += support.removed;
      for (const id of support.photoIds) await deleteMedia(id);
    }
    if (includesAccount && subject.accountEmail) {
      deleted.walletFiles += await deleteWalletOwner(subject.accountEmail);
      const result = await deleteAccount(subject.accountEmail);
      deleted.account = result.ok;
    }
  } catch {
    return json({ error: "Not everything could be deleted. Please try again.", code: "partial", deleted }, 503);
  }
  const response = json({ ok: true, deleted });
  if (deleted.account && subject.via === "cookie") response.cookies.set(accountCookieName(), "", { maxAge: 0, path: "/" });
  return response;
}

/** Whose support messages: the account, and each trip identity (app sign-in). */
function supportSubjects(subject: Subject): { account?: string | null; group?: string; participantId?: string }[] {
  return [
    ...(subject.accountEmail ? [{ account: subject.accountEmail }] : []),
    ...subject.chats.map((c) => ({ group: c.group, participantId: c.memberId })),
  ];
}

async function countSupport(subject: Subject): Promise<number> {
  const ids = new Set<string>();
  for (const who of supportSubjects(subject)) for (const id of await supportIdsFor(who)) ids.add(id);
  return ids.size;
}
