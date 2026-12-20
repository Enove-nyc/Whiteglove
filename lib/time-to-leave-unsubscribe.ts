/**
 * Signed unsubscribe links for the time-to-leave emails (PR #570 N1).
 * The token carries the address and an HMAC of it, so the link works without
 * signing in and cannot be changed to another address. Opting out writes
 * white-glove:time-to-leave:off:<email>, which only stops time-to-leave emails.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { redis } from "@/lib/account-core";

export const LEAVE_UNSUBSCRIBE_PATH = "/unsubscribe/time-to-leave";

function secret(): string | null {
  return process.env.WHITE_GLOVE_SESSION_SECRET?.trim() || process.env.ADMIN_PASSWORD?.trim() || null;
}

function mac(email: string, key: string): string {
  return createHmac("sha256", key).update("time-to-leave-unsubscribe\n" + email).digest("base64url");
}

export function leaveUnsubscribeToken(email: string): string | null {
  const key = secret();
  if (!key) return null;
  const normalized = email.trim().toLowerCase();
  return Buffer.from(normalized, "utf8").toString("base64url") + "." + mac(normalized, key);
}

export function readLeaveUnsubscribeToken(token: string | null | undefined): string | null {
  const key = secret();
  if (!key || !token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  let email: string;
  try {
    email = Buffer.from(token.slice(0, dot), "base64url").toString("utf8");
  } catch {
    return null;
  }
  const given = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(mac(email, key));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return email;
}

/** Production links use www. A preview deployment links to its own origin, so preview emails stay on the preview. */
export const PRODUCTION_ORIGIN = "https://www.whitegloveitineraries.com";

export function leaveLinkOrigin(requestUrl?: string | null): string {
  if (!requestUrl) return PRODUCTION_ORIGIN;
  try {
    const u = new URL(requestUrl);
    if (u.hostname.endsWith(".workers.dev") || u.hostname === "localhost" || u.hostname === "127.0.0.1") return u.origin;
  } catch { /* production */ }
  return PRODUCTION_ORIGIN;
}

export function leaveUnsubscribeUrl(email: string, lang: string, origin = PRODUCTION_ORIGIN): string | null {
  const token = leaveUnsubscribeToken(email);
  if (!token) return null;
  return origin + LEAVE_UNSUBSCRIBE_PATH + "?token=" + encodeURIComponent(token) + (lang !== "en" ? "&lang=" + lang : "");
}

const offKey = (email: string) => "white-glove:time-to-leave:off:" + email.trim().toLowerCase();

export async function optOutOfLeaveEmails(email: string): Promise<boolean> {
  const res = await redis(["SET", offKey(email), new Date().toISOString()]);
  return Boolean(res);
}

export async function optedOutOfLeaveEmails(email: string): Promise<boolean> {
  const res = await redis<string | null>(["GET", offKey(email)]);
  return Boolean(res?.result);
}

/** Turns time-to-leave emails back on for this address (preview testing only). */
export async function resubscribeLeaveEmails(email: string): Promise<boolean> {
  const res = await redis(["DEL", offKey(email)]);
  return Boolean(res);
}
