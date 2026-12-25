import { randomBytes } from "node:crypto";
import { rcmd } from "@/lib/traveler-identity";

/** Read-only AI assistant links (D-06, F-059). The token is the only credential. */
export type AiLinkRecord = { ownerEmail: string; tripId: string; createdAt: string };

const tokenKey = (token: string) => "wgi:ai-link:" + token;
const ownerKey = (email: string) => "wgi:ai-links:" + email.toLowerCase();

export function newAiToken(): string {
  return randomBytes(24).toString("base64url");
}

export async function createAiLink(ownerEmail: string, tripId: string): Promise<string> {
  const token = newAiToken();
  const record: AiLinkRecord = { ownerEmail: ownerEmail.toLowerCase(), tripId, createdAt: new Date().toISOString() };
  await rcmd(["SET", tokenKey(token), JSON.stringify(record)]);
  await rcmd(["SADD", ownerKey(ownerEmail), token]);
  return token;
}

export async function readAiLink(token: string): Promise<AiLinkRecord | null> {
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
  const raw = await rcmd<string | null>(["GET", tokenKey(token)]);
  if (!raw) return null;
  try { return JSON.parse(raw) as AiLinkRecord; } catch { return null; }
}

export async function listAiLinks(ownerEmail: string): Promise<string[]> {
  const tokens = await rcmd<string[] | null>(["SMEMBERS", ownerKey(ownerEmail)]);
  return Array.isArray(tokens) ? tokens : [];
}

export async function revokeAiLink(ownerEmail: string, token: string): Promise<boolean> {
  const record = await readAiLink(token);
  if (!record || record.ownerEmail !== ownerEmail.toLowerCase()) return false;
  await rcmd(["DEL", tokenKey(token)]);
  await rcmd(["SREM", ownerKey(ownerEmail), token]);
  return true;
}

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PRIVATE_KEYS = /^(email|phone|passport|passportNumber|attachments|attachment|documents|document|files|fileUrl|wallet|confirmationEmail)$/i;

/** Drops emails, phone-like contact fields and private documents from a trip payload. */
export function redactForAi(value: unknown): unknown {
  if (typeof value === "string") return value.replace(EMAIL, "[removed]");
  if (Array.isArray(value)) return value.map(redactForAi);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (PRIVATE_KEYS.test(key)) continue;
    out[key] = redactForAi(child);
  }
  return out;
}

export function aiTripText(trip: unknown): string {
  const clean = redactForAi(trip) as Record<string, unknown>;
  const lines: string[] = [];
  const title = typeof clean.title === "string" ? clean.title : "Trip";
  lines.push(title);
  if (typeof clean.startDate === "string" || typeof clean.endDate === "string") {
    lines.push([clean.startDate, clean.endDate].filter(Boolean).join(" to "));
  }
  const flights = Array.isArray(clean.flights) ? clean.flights as Record<string, unknown>[] : [];
  for (const flight of flights) {
    lines.push(["Flight", flight.from, "to", flight.to, flight.date, flight.departTime].filter(Boolean).join(" "));
  }
  const lodging = Array.isArray(clean.lodging) ? clean.lodging as Record<string, unknown>[] : [];
  for (const stay of lodging) {
    lines.push(["Stay", stay.name, stay.checkIn, stay.checkOut].filter(Boolean).join(" "));
  }
  const activities = Array.isArray(clean.activities) ? clean.activities as Record<string, unknown>[] : [];
  for (const activity of activities) {
    lines.push(["Stop", activity.date, activity.time, activity.name || activity.title, activity.place].filter(Boolean).join(" "));
  }
  return lines.join("\n") + "\n";
}
