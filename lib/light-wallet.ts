import { readWalletConfig, type WalletItemType } from "@/lib/google-wallet";

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "cache-control": "private, no-store" } });
}

async function stores() {
  const core = await import("@/lib/account-core");
  const roles = await import("@/lib/trip-roles");
  const identity = await import("@/lib/traveler-identity");
  const wallet = await import("@/lib/google-wallet");
  return { ...core, ...roles, ...identity, walletSaveUrl: wallet.walletSaveUrl };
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
  const store = await stores();
  const asker = store.normalizeId(email);
  const resolved = await store.resolveTripShare(share);
  if (!resolved) return false;
  if (asker === resolved.ownerEmail) return true;
  const trip = await store.getTripForIdentity(resolved.ownerEmail, resolved.tripId);
  if (!trip) return false;
  if (resolved.travelerId) {
    const rec = await store.readJson<{ invitedEmail?: string }>(store.travelerShareKey(share));
    const traveler = trip.itinerary.travelers?.find((person) => person.id === resolved.travelerId);
    const invited = store.normalizeId(rec?.invitedEmail ?? traveler?.email ?? "");
    if (invited && invited === asker) return true;
    if (traveler?.participantRole === "co-organizer" && store.normalizeId(traveler.email ?? "") === asker) return true;
  }
  const collaborators = store.readCollaborators(trip.collaborators);
  return store.may("view", { owner: resolved.ownerEmail, asker, collaborators });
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
  const store = await stores();
  const resolved = await store.resolveTripShare(share);
  if (!resolved) return json({ error: "That trip is not here." }, 404);

  let allowed = false;
  const bearer = store.bearerOf(request);
  if (bearer) {
    const verified = await store.verifyAccessToken(bearer).catch(() => null);
    if (verified?.ok) {
      const { shareAtIssue, expiresAt: _expires, ...traveler } = verified.value;
      void _expires;
      allowed = await store.mayUseShare(traveler, share, shareAtIssue);
    }
  }
  const email = store.readSessionEmail(cookie(request, store.accountCookieName()));
  if (!allowed && email) allowed = await memberOfTrip(share, email);
  if (!allowed) {
    const traveler = await store.webTravelerForDoor({ get(name: string) { const value = cookie(request, name); return value ? { value } : undefined; } }, share).catch(() => null);
    allowed = Boolean(traveler);
  }
  if (!allowed) return json({ error: "Please sign in first." }, 401);

  const trip = await store.getTripForIdentity(resolved.ownerEmail, resolved.tripId);
  if (!trip) return json({ error: "That trip is not here." }, 404);
  const kind = url.searchParams.get("kind") === "i" ? "i" : "t";
  const saveUrl = await store.walletSaveUrl(trip.itinerary, type, item, url.origin, "/" + kind + "/" + encodeURIComponent(share) + "/app");
  if (!saveUrl) return json({ error: "That item is not here." }, 404);
  return json({ saveUrl, itemId: item, type });
}

