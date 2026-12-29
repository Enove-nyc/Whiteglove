import { accountCookieName, getTripForIdentity, normalizeId, readJson, readSessionEmail, resolveTripShare, travelerShareKey } from "@/lib/account-core";
import { readCollaborators, may } from "@/lib/trip-roles";
import { readWalletConfig, walletSaveUrl, type WalletItemType } from "@/lib/google-wallet";
import { bearerOf, mayUseShare, verifyAccessToken, webTravelerForDoor } from "@/lib/traveler-identity";

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
}

function cookie(request: Request, name: string) {
  const raw = request.headers.get("cookie") ?? "";
  for (const part of raw.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) { const raw = rest.join("="); try { return decodeURIComponent(raw); } catch { return raw; } }
  }
  return undefined;
}

async function memberOfTrip(share: string, email: string): Promise<boolean> {
  const asker = normalizeId(email);
  const resolved = await resolveTripShare(share);
  if (!resolved) return false;
  if (asker === resolved.ownerEmail) return true;
  const trip = await getTripForIdentity(resolved.ownerEmail, resolved.tripId);
  if (!trip) return false;
  if (resolved.travelerId) {
    const rec = await readJson<{ invitedEmail?: string }>(travelerShareKey(share));
    const traveler = trip.itinerary.travelers?.find((person) => person.id === resolved.travelerId);
    const invited = normalizeId(rec?.invitedEmail ?? traveler?.email ?? "");
    if (invited && invited === asker) return true;
    if (traveler?.participantRole === "co-organizer" && normalizeId(traveler.email ?? "") === asker) return true;
  }
  const collaborators = readCollaborators(trip.collaborators);
  return may("view", { owner: resolved.ownerEmail, asker, collaborators });
}

export async function serveLightWallet(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (!readWalletConfig()) return json({ error: "wallet_unavailable" }, 503);
  if (url.searchParams.get("status") === "1") return json({ available: true });

  const share = url.searchParams.get("share")?.trim() ?? "";
  const item = url.searchParams.get("item")?.trim() ?? "";
  const type = url.searchParams.get("type") as WalletItemType | null;
  if (!share || !item || (type !== "flight" && type !== "lodging" && type !== "activity")) {
    return json({ error: "Name the trip item." }, 400);
  }
  const resolved = await resolveTripShare(share);
  if (!resolved) return json({ error: "That trip is not here." }, 404);

  let allowed = false;
  const bearer = bearerOf(request);
  if (bearer) {
    const verified = await verifyAccessToken(bearer).catch(() => null);
    if (verified?.ok) {
      const { shareAtIssue, expiresAt: _expires, ...traveler } = verified.value;
      void _expires;
      allowed = await mayUseShare(traveler, share, shareAtIssue);
    }
  }
  const email = readSessionEmail(cookie(request, accountCookieName()));
  if (!allowed && email) allowed = await memberOfTrip(share, email);
  if (!allowed) {
    const traveler = await webTravelerForDoor({ get(name: string) { const value = cookie(request, name); return value ? { value } : undefined; } }, share).catch(() => null);
    allowed = Boolean(traveler);
  }
  if (!allowed) return json({ error: "Please sign in first." }, 401);

  const trip = await getTripForIdentity(resolved.ownerEmail, resolved.tripId);
  if (!trip) return json({ error: "That trip is not here." }, 404);
  const kind = url.searchParams.get("kind") === "i" ? "i" : "t";
  const saveUrl = await walletSaveUrl(trip.itinerary, type, item, url.origin, "/" + kind + "/" + encodeURIComponent(share) + "/app");
  if (!saveUrl) return json({ error: "That item is not here." }, 404);
  return json({ saveUrl, itemId: item, type });
}

