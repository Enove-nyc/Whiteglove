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

export function leaveUnsubscribeUrl(email: string, lang: string): string | null {
  const token = leaveUnsubscribeToken(email);
  if (!token) return null;
  return "https://www.whitegloveitineraries.com" + LEAVE_UNSUBSCRIBE_PATH + "?token=" + encodeURIComponent(token) + (lang !== "en" ? "&lang=" + lang : "");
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
