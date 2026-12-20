import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { identityKey } from "@/lib/identity";

export type TripGroupMember = { id: string; name: string; group: string; credential?: string };
export function groupKey(code: string): string {
  return createHash("sha256").update(code).digest("hex");
}
/** Same existing ID for a family member on every device and invite link. */
export function familyChatMember(ownerEmail: string, tripId: string, accountEmail: string, name: string): TripGroupMember {
  // identityKey, like tripGroup() in lib/traveler-identity.ts, so both always name the same group.
  const group = groupKey(JSON.stringify([identityKey(ownerEmail), tripId]));
  return { id: groupKey(JSON.stringify([group, accountEmail])), name: name.trim().slice(0, 60) || "Traveler", group };
}
export function memberCookieName(code: string): string {
  return `wg-trip-member-${groupKey(code).slice(0, 16)}`;
}
export function signMember(member: TripGroupMember, secret: string): string {
  const payload = Buffer.from(JSON.stringify(member)).toString("base64url");
  return `${payload}.${createHmac("sha256", secret).update(payload).digest("base64url")}`;
}
export function readMember(value: string | undefined, code: string, secret: string, expectedGroup = groupKey(code)): TripGroupMember | null {
  if (!value || value.length > 1024 || !secret) return null;
  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra || !/^[A-Za-z0-9_-]{43}$/.test(signature)) return null;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;
  try {
    const member = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as TripGroupMember;
    return member.group === expectedGroup && (member.credential ?? member.group) === groupKey(code) && typeof member.id === "string" && /^[a-f0-9-]{36}$/.test(member.id)
      && typeof member.name === "string" && member.name.trim().length > 0 && member.name.length <= 60 ? member : null;
  } catch { return null; }
}
