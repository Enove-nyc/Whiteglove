import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Does this request carry `Authorization: Bearer <secret>`? Compared in
 * constant time: both values are hashed first so the comparison takes the
 * same time whatever was sent and whatever its length (#569 N2).
 * An empty or missing secret never matches.
 */
export function bearerMatches(authorization: string | null | undefined, secret: string | null | undefined): boolean {
  if (!secret) return false;
  const given = authorization ?? "";
  if (!given.startsWith("Bearer ")) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given.slice("Bearer ".length)), digest(secret));
}
