/**
 * WHO MAY READ A TRIP THROUGH THE NATIVE API, AND WHAT THEY ARE TOLD.
 *
 * Kept apart from the route so the decision can be tested with hand-made
 * loaders (no Redis, no cookies). The route passes in the real loaders from
 * lib/account-store.ts.
 *
 * TODAY: the share code in the path is the read credential, exactly as on the
 * website (/i/{shareId} and /t/{shareId}). A signed-in website cookie is
 * honoured the same way the trip-file route honours it, so an organizer's own
 * "self" code and a traveler's personal invite still open.
 *
 * LATER (identity): a bearer access token resolves to a server-owned
 * (trip, traveler) participant. That plugs in at `NativeViewer.bearer` —
 * see viewerFromRequest in the route. Nothing reads it yet, on purpose: an
 * unverified token must never widen access.
 */

import type { Itinerary } from "@/data/itinerary";
import type { NativeErrorCode } from "@/types/native-api";
import type { TravelerGrant } from "@/lib/account-store";

export type NativeViewer = {
  /** Email from the website session cookie, when there is one. */
  sessionEmail?: string | null;
  /**
   * IDENTITY HOOK. The raw bearer token, once identity ships. Ignored today.
   * When identity lands: verify it, map it to { tripKey, participantId }, and
   * only then let it stand in for sessionEmail on /t/ links.
   */
  bearer?: string | null;
  /**
   * What a VERIFIED identity bearer token stands for (traveler identity,
   * WGI_TRAVELER_CODES=1): the route verifies the token first and passes only
   * the grant, so an unverified token never reaches this file.
   */
  grant?: TravelerGrant | null;
};

export type ResolvedShare = { kind: "i" | "t"; ownerEmail: string; itinerary: Itinerary };

export type NativeShareLoaders = {
  wholeTrip: (shareId: string, viewerEmail?: string | null) => Promise<{ ownerEmail: string; itinerary: Itinerary } | null>;
  travelerTrip: (shareId: string, viewerEmail?: string | null, grant?: TravelerGrant | null) => Promise<{ ownerEmail: string; itinerary: Itinerary } | null>;
  shareKind: (shareId: string) => Promise<string | null>;
  /** True when the organizer stopped or replaced this exact link. */
  isRevoked: (shareId: string) => Promise<boolean>;
};

export type NativeShareResult =
  | { ok: true; share: ResolvedShare }
  | { ok: false; status: 404 | 401 | 410; code: NativeErrorCode };

/** Share codes are short opaque tokens. Anything else is not worth a store read. */
export function plausibleShareId(shareId: string): boolean {
  return /^[A-Za-z0-9_-]{4,128}$/.test(shareId);
}

export async function resolveNativeShare(shareId: string, viewer: NativeViewer, load: NativeShareLoaders): Promise<NativeShareResult> {
  if (!plausibleShareId(shareId)) return { ok: false, status: 404, code: "not_found" };
  const email = viewer.sessionEmail ?? null;

  const whole = await load.wholeTrip(shareId, email);
  if (whole) return { ok: true, share: { kind: "i", ownerEmail: whole.ownerEmail, itinerary: whole.itinerary } };

  // A traveler's own /t/ link needs to know who is asking (today: the website
  // session; later: the bearer token). Without either it cannot open.
  const grant = viewer.grant ?? null;
  if (email || grant) {
    const traveler = await load.travelerTrip(shareId, email, grant);
    if (traveler) return { ok: true, share: { kind: "t", ownerEmail: traveler.ownerEmail, itinerary: traveler.itinerary } };
  }

  // Only now, on the miss path, ask why — so a good link costs no extra read.
  if (await load.isRevoked(shareId)) return { ok: false, status: 410, code: "link_expired" };
  if (!email && (await load.shareKind(shareId)) === "self") return { ok: false, status: 401, code: "signin_required" };
  return { ok: false, status: 404, code: "not_found" };
}

/** A weak ETag over the body (minus syncedAt), via Web Crypto so it costs no JS CPU. */
export async function etagFor(body: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  let hex = "";
  for (let i = 0; i < 12; i++) hex += digest[i].toString(16).padStart(2, "0");
  return `W/"${hex}"`;
}

export function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false;
  return header.split(",").some((tag) => tag.trim() === etag || tag.trim() === "*");
}
