import { sameOrigin } from "@/lib/secure-access";

/**
 * May this request change the account wallet (upload or delete a file)?
 *
 * The wallet is opened with a cookie: the website session, or a traveler's door cookie.
 * SameSite=Lax already keeps those cookies off cross-site POST and DELETE, and the
 * existing sameOrigin check refuses a foreign Origin. This adds the browser's own
 * Sec-Fetch-Site signal: "cross-site" is refused even when no Origin is sent.
 *
 * Allowed: same-origin and same-site requests, and requests with neither header, which
 * is how the native app calls with its bearer token (same convention as sameOrigin).
 */
export function walletMutationAllowed(request: {
  headers: { get(name: string): string | null };
  nextUrl?: { host: string };
}): boolean {
  const site = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (site === "cross-site") return false;
  return sameOrigin(request);
}
