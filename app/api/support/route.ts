import { after, NextRequest, NextResponse } from "next/server";
import { accountCookieName, getCurrentAccountSummary } from "@/lib/account-store";
import { decodedBase64Size, splitChatDataUrl } from "@/lib/chat-media";
import { sendSupportMessage } from "@/lib/email";
import { deleteMedia, putChatMedia } from "@/lib/media";
import { rateLimit, requesterKey } from "@/lib/rate-limit";
import { sameOrigin } from "@/lib/secure-access";
import { findSupportByClientId, saveSupportMessage, sweepExpiredSupport, SUPPORT_TYPES, type SupportDiagnostics, type SupportType } from "@/lib/support-store";
import { bearerOf, verifyAccessToken } from "@/lib/traveler-identity";

export const dynamic = "force-dynamic";

/**
 * POST /api/support — "Contact support" from the app (Settings → Contact
 * support) and the website's help form. Spec: docs/support-api-needs.md;
 * contract: docs/app-2.0.3-server-contract.md §6.
 *
 * Signed in or not. A Bearer (app) or the website cookie attaches the account;
 * a Bearer that is expired or revoked is ignored and the message is accepted
 * signed out, so a stale sign-in never blocks support. Always JSON:
 *   201 {ok: true, id}            stored (or a repeat of a stored clientMessageId)
 *   400 {error, message}           bad type, message, photo, clientMessageId or locale
 *   413 {error: "too_large"}       photo over 2 MB decoded, or body over 3 MB
 *   429 {error: "rate_limited"}    with Retry-After (per address, per account)
 *   503 {error: "unavailable"}     storage down; nothing was saved
 */
const MAX_BODY = 3 * 1024 * 1024;
const MAX_PHOTO = 2 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function reply(data: Record<string, unknown>, status: number, headers: Record<string, string> = {}) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store", ...headers } });
}
const refuse = (error: string, message: string, status = 400) => reply({ error, message }, status);

function readDiagnostics(value: unknown): SupportDiagnostics | null | undefined {
  if (value === null || value === undefined) return null;
  if (typeof value !== "object" || Array.isArray(value)) return undefined;
  const d = value as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 120) : null);
  const appVersion = str(d.appVersion), deviceModel = str(d.deviceModel), osVersion = str(d.osVersion);
  const versionCode = d.versionCode === null || d.versionCode === undefined ? null : Number.isInteger(d.versionCode) ? (d.versionCode as number) : undefined;
  if (appVersion === null || deviceModel === null || osVersion === null || versionCode === undefined) return undefined;
  return { appVersion, versionCode, deviceModel, osVersion };
}

export async function POST(request: NextRequest) {
  try {
    if (!sameOrigin(request)) return refuse("cross_site", "Please send this from our website or app.", 403);
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > MAX_BODY) return reply({ error: "too_large", message: "That message is too large to send." }, 413);
    const raw = await request.text();
    if (raw.length > MAX_BODY) return reply({ error: "too_large", message: "That message is too large to send." }, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw) as Record<string, unknown>; } catch { return refuse("bad_request", "We couldn't read that message."); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return refuse("bad_request", "We couldn't read that message.");

    const cmid = typeof body.clientMessageId === "string" ? body.clientMessageId.trim() : "";
    if (!UUID.test(cmid)) return refuse("bad_client_message_id", "The message id is missing.");
    // A retry of something already stored: the same success, before any limit.
    const prior = await findSupportByClientId(cmid);
    if (prior) return reply({ ok: true, id: prior }, 201);

    const type = body.type as SupportType;
    if (!SUPPORT_TYPES.includes(type)) return refuse("bad_type", "Choose what this is about.");
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!message || message.length > 2000) return refuse("bad_message", "Write a message of up to 2,000 characters.");
    // "en" (or left out), "he" and "es" (Spanish, since the 2.0.3 bug-fix round).
    const locale = body.locale === "he" || body.locale === "es" ? body.locale : body.locale === "en" || body.locale === undefined ? "en" : null;
    if (!locale) return refuse("bad_locale", "Unknown language.");
    const diagnostics = readDiagnostics(body.diagnostics);
    if (diagnostics === undefined) return refuse("bad_diagnostics", "The device details couldn't be read.");
    let photo: { base64: string; size: number } | null = null;
    if (body.photo !== null && body.photo !== undefined) {
      const parts = typeof body.photo === "string" ? splitChatDataUrl(body.photo) : null;
      if (!parts || parts.contentType !== "image/jpeg") return refuse("bad_photo", "Attach a JPG photo.");
      const size = decodedBase64Size(parts.base64);
      if (size <= 0) return refuse("bad_photo", "That photo couldn't be read.");
      if (size > MAX_PHOTO) return reply({ error: "too_large", message: "That photo is too large (2 MB at most)." }, 413);
      photo = { base64: parts.base64, size };
    }

    // Who, when known. Nothing the sender typed decides this.
    let account: string | undefined;
    let traveler: { group: string; participantId: string; name: string } | undefined;
    const bearer = bearerOf(request);
    if (bearer) {
      const verified = await verifyAccessToken(bearer).catch(() => null);
      if (verified?.ok) {
        traveler = { group: verified.value.group, participantId: verified.value.participantId, name: verified.value.name };
        account = verified.value.accountEmail ?? undefined;
      }
    } else {
      const summary = await getCurrentAccountSummary(request.cookies.get(accountCookieName())?.value).catch(() => null);
      account = summary?.email ?? undefined;
    }

    const retry = (seconds: number) => reply({ error: "rate_limited", message: "Please wait a little before sending another message." }, 429, { "Retry-After": String(seconds) });
    const byIp = await rateLimit(`support:ip:${requesterKey(request.headers)}`, { limit: 10, windowSeconds: 60 * 60 });
    if (!byIp.ok) return retry(byIp.retryAfter);
    const who = account ?? (traveler ? `${traveler.group}:${traveler.participantId}` : null);
    if (who) {
      const byAccount = await rateLimit(`support:who:${who}`, { limit: 20, windowSeconds: 24 * 60 * 60 });
      if (!byAccount.ok) return retry(byAccount.retryAfter);
    }

    let photoMediaId: string | undefined;
    if (photo) {
      const bytes = new Uint8Array(Buffer.from(photo.base64, "base64"));
      if (bytes.length === 0 || bytes.length > MAX_PHOTO) return refuse("bad_photo", "That photo couldn't be read.");
      photoMediaId = (await putChatMedia("image/jpeg", bytes, { kind: "support" })) ?? undefined;
      if (!photoMediaId) return reply({ error: "unavailable", message: "We couldn't save the photo. Nothing was sent; please try again." }, 503);
    }
    const via = request.headers.get("x-wgi-client")?.startsWith("native/") || bearer ? "app" : "web";
    const saved = await saveSupportMessage(cmid, { type, message, locale, diagnostics, ...(photoMediaId ? { photoMediaId } : {}), ...(account ? { account } : {}), ...(traveler ? { traveler } : {}), via });
    if (saved.duplicate) {
      if (photoMediaId) await deleteMedia(photoMediaId).catch(() => undefined);
      return reply({ ok: true, id: saved.id }, 201);
    }

    // After the answer, kept alive by the runtime (OpenNext waitUntil): the
    // email, and a small sweep of photos whose messages passed retention.
    // Outside a request scope (tests) there is no after(); the message is
    // already stored, so that must never turn into an error.
    try {
      after(async () => {
        await sendSupportMessage({ id: saved.id, type, message, locale, via, account, travelerName: traveler?.name, diagnostics, photoBase64: photo?.base64 }).catch(() => false);
        try {
          for (const photoId of await sweepExpiredSupport(10)) await deleteMedia(photoId).catch(() => undefined);
        } catch { /* the next message sweeps again */ }
      });
    } catch { /* stored; the admin screen has it */ }
    return reply({ ok: true, id: saved.id }, 201);
  } catch {
    return reply({ error: "unavailable", message: "Support is unavailable just now. Nothing was sent; please try again or email us." }, 503);
  }
}

/** Anything but POST still answers JSON, never a web page. */
export async function GET() {
  return reply({ error: "method_not_allowed", message: "Send a POST." }, 405);
}
