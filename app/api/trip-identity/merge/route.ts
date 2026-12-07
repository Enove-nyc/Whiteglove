import { NextRequest } from "next/server";
import { disabledResponse, guarded, identityError, identityJson, readBody } from "@/lib/native-identity-http";
import { listMerges, mergeParticipants } from "@/lib/traveler-identity-merge";
import { organizerOf } from "@/lib/trip-identity-web";

/** GET ?trip= → {merges}: the last 100 merges, newest first (undo within 30 days). */
export async function GET(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const who = await organizerOf(request, request.nextUrl.searchParams.get("trip"));
    if (!who.ok) return who.response as never;
    const merges = await listMerges(who.ownerEmail, who.tripId);
    return identityJson({ merges: merges.map(({ retired, walletCopies, ...rest }) => ({ ...rest, retired: retired.map((m) => ({ id: m.id, name: m.name })), walletFiles: walletCopies.length })) });
  });
}
/** POST {tripId, from: [memberId…], into: memberId} → {merge}. */
export async function POST(request: NextRequest) {
  const off = disabledResponse(); if (off) return off;
  return guarded(async () => {
    const body = await readBody<{ tripId?: unknown; from?: unknown; into?: unknown }>(request);
    if (!body) return identityError(400, "bad-request", "That request could not be read.");
    const who = await organizerOf(request, body.tripId);
    if (!who.ok) return who.response as never;
    const result = await mergeParticipants(who.ownerEmail, who.tripId, body.from, body.into, who.ownerEmail);
    if (!result.ok) return identityError(result.status, "bad-request", result.error);
    const { retired, walletCopies, ...rest } = result.entry;
    return identityJson({ merge: { ...rest, retired: retired.map((m) => ({ id: m.id, name: m.name })), walletFiles: walletCopies.length } });
  });
}
