[... earlier output omitted: 3170 lines, 159240 characters dropped from the start ...]
 * The one function the server asks before it changes a shared trip. It reads
 * the owner's own record every time rather than trusting anything the browser
 * sent, because the browser is where somebody would lie about being an editor.
 */
export async function tripAccessFor(ownerEmail: string, asker: string | null) {
  const owner = normalizeId(ownerEmail);
  const collaborators = readCollaborators((await getAccountData(owner)).itineraryCollaborators);
  const who = asker ? normalizeId(asker) : null;
  const at = { owner, asker: who, collaborators };
  return {
    role: who && who === owner ? ("owner" as const) : roleOf(who, collaborators),
    canView: may("view", at),
    canComment: may("comment", at),
    canEdit: may("edit", at),
  };
}

/** Existing collaboration permissions, resolved to the actual trip rather than the owner's active trip. */
export async function tripAccessByCode(code:string,asker:string){
  const personal=await getSharedTraveler(code,asker);
  if(personal?.privateInvite && personal.traveler.participantRole==="co-organizer" && normalizeId(personal.traveler.email??"")===normalizeId(asker)){
    return {owner:personal.ownerEmail,tripId:personal.tripId,itinerary:personal.currentItinerary,personal:true,access:{role:"editor" as const,canView:true,canComment:true,canEdit:true}};
  }
  const shared=await getSharedItineraryByShareId(code,asker);
  if(!shared?.tripId)return null;
  const data=await getAccountData(shared.ownerEmail);const trip=withTrips(data).trips.find(t=>t.id===shared.tripId&&t.shareId===code);
  if(!trip)return null;
  const collaborators=readCollaborators(trip.collaborators);const at={owner:shared.ownerEmail,asker:normalizeId(asker),collaborators};
  if(!may("view",at))return null;
  return {owner:shared.ownerEmail,tripId:trip.id,itinerary:trip.itinerary,personal:false,access:{role:at.owner===at.asker?"owner" as const:roleOf(at.asker,collaborators),canView:true,canComment:may("comment",at),canEdit:may("edit",at)}};
}

/** Ensure a public share token exists for this account's trip; returns it. */
export async function ensureItineraryShare(email: string): Promise<string | null> {
  if (!hasAccountStorage()) return null;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  if (data.itineraryShareId) {
    // Make sure the reverse lookup exists (self-heal).
    await writeJson(shareKey(data.itineraryShareId), { ownerEmail: normalized, createdAt: new Date().toISOString() });
    return data.itineraryShareId;
  }
  const token = shareToken();
  const wrote = await writeJson(shareKey(token), { ownerEmail: normalized, createdAt: new Date().toISOString() });
  if (!wrote) return null;
  await patchAccountData(normalized, { itineraryShareId: token });
  return token;
}

/** Stop sharing: remove the public link and every collaborator's access. */
export async function stopItineraryShare(email: string) {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  if (data.itineraryShareId) await deleteKey(shareKey(data.itineraryShareId));
  for (const collaborator of readCollaborators(data.itineraryCollaborators)) {
    await removeFromSharedWith(collaborator.person, normalized);
  }
  await patchAccountData(normalized, { itineraryShareId: undefined, itineraryCollaborators: [] });
  return true;
}

/**
 * WHO IS ON THE OTHER END OF A CODE.
 *
 * "client" — the code an adviser sends to the person taking the trip. Two
 * people, so there is a conversation, and the app shows Messages.
 *
 * "self" — the code somebody makes for their own trip, on their own phone.
 * One person. There is nobody to message, so the app shows no Messages tab
 * and resolveCompanionShare refuses the token outright, which closes the chat
 * and report routes to it server-side rather than hiding a tab.
 *
 * This is a fact about the CODE, not about the plan behind it. An Advisor Pro
 * carrying her own family's trip gets the same silence as a Trip Pass holder,
 * because in both cases the thread would be addressed to the reader.
 */
export type ShareKind = "client" | "self";

function isShareKind(value: unknown): value is ShareKind {
  return value === "client" || value === "self";
}

/** Owner's personal chat entry. The share token must still belong to this exact trip. */
export async function getOwnedTripChatAccess(shareId: string, viewerEmail: string) {
  const ownerEmail = await getShareOwnerEmail(shareId);
  if (!ownerEmail || ownerEmail !== normalizeId(viewerEmail)) return null;
  const trip = withTrips(await getAccountData(ownerEmail)).trips.find(t => t.shareId === shareId);
  return trip ? { ownerEmail, tripId: trip.id } : null;
}

/**
 * What kind of code this is. A record written before kinds existed has none,
 * and reads as "client" — every code that exists today was made by an adviser
 * to send to somebody, so the default has to keep their threads open.
 */
export async function getShareKind(shareId: string): Promise<ShareKind | null> {
  const rec = await readJson<{ ownerEmail?: unknown; kind?: unknown }>(shareKey(shareId));
  if (!rec?.ownerEmail) return null;
  return isShareKind(rec.kind) ? rec.kind : "client";
}

/**
 * Read a shared trip by its public token (read-only view).
 *
 * PER TRIP, not per account. The link resolves to the ONE trip that carries
 * this token — so a client sent their own link sees their own itinerary and
 * never another of the agency's trips, whichever trip happens to be open in the
 * planner. A token from before trips had their own share links has no trip that
 * matches, and falls back to the open trip, which is exactly the one it was.
 */
export async function getSharedItineraryByShareId(shareId: string, viewerEmail?: string | null) {
  const { readShareExpiry, shareExpiryPassed } = await import("@/lib/share-expiry");
  const share = await readJson<{ ownerEmail: string; kind?: ShareKind }>(shareKey(shareId));
  const ownerEmail = share?.ownerEmail;
  if (!ownerEmail || (share.kind === "self" && normalizeId(viewerEmail ?? "") !== ownerEmail)) return null;
  if (normalizeId(viewerEmail ?? "") !== ownerEmail && shareExpiryPassed(await readShareExpiry(shareId))) return null;
  const [data, record] = await Promise.all([getAccountData(ownerEmail), getAccountRecord(ownerEmail)]);
  const trip = withTrips(data).trips.find((t) => t.shareId === shareId);
  if (share.kind === "self" && !trip) return null;
  const itinerary = trip?.itinerary ?? data.itinerary; // legacy: the account-level share is the open trip
  if (!itinerary) return null;
  // Who the trip was planned for, and by whom — the two names the client reads
  // to know the itinerary is theirs.
  const client = trip?.client?.trim() ?? "";
  const advisor = trip?.advisor?.trim() ?? "";
  // Boarding passes and tickets leave the account only where the adviser has
  // said so, file by file (see lib/attachments.ts). Anything not shared is
  // gone from what the client is handed rather than present and refused: a
  // reference left behind would tell them a document exists and is being
  // withheld, which is a worse answer than silence.
  return {
    itinerary: travelerAttachments(normalizeId(viewerEmail??"")===ownerEmail?markOrganizerTraveler(itinerary, ownerEmail):redactForTraveler(markOrganizerTraveler(itinerary, ownerEmail),"",{individual:true})),
    ownerName: record?.name,
    ownerEmail,
    client,
    advisor,
    tripId: trip?.id,
  };
}

/* ---- per-trip sharing: one link, locked to one itinerary ---------------- */

/** The share token on a specific trip, if it has one. */
export async function getTripShareState(email: string, tripId: string): Promise<{ shareId: string | null }> {
  const data = await getAccountData(email);
  const trip = withTrips(data).trips.find((t) => t.id === tripId);
  return { shareId: trip?.shareId ?? null };
}

/**
 * Ensure a public token on ONE trip (not the open one), and return it.
 *
 * The token is written onto the trip itself and into the reverse lookup that
 * maps it back to this owner. Reusing an existing token self-heals the lookup,
 * the same way the account-level share does.
 */
export async function ensureTripShare(email: string, tripId: string, kind: ShareKind = "client"): Promise<string | null> {
  if (!hasAccountStorage()) return null;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return null;
  if (trip.shareId) {
    // Self-healing rewrite. The kind is NOT overwritten from the argument
    // here: a code already sent to a client stays a client code even if this
    // is later called for the owner's own phone, because downgrading it would
    // silently close a conversation that is already running.
    const existing = await readJson<{ kind?: unknown }>(shareKey(trip.shareId));
    await writeJson(shareKey(trip.shareId), {
      ownerEmail: normalized,
      kind: isShareKind(existing?.kind) ? existing.kind : "client",
      createdAt: new Date().toISOString(),
    });
    return trip.shareId;
  }
  const token = shareToken();
  const wrote = await writeJson(shareKey(token), { ownerEmail: normalized, kind, createdAt: new Date().toISOString() });
  if (!wrote) return null;
  const next = trips.map((t) => (t.id === tripId ? { ...t, shareId: token, updatedAt: new Date().toISOString() } : t));
  const saved = await writeTrips(normalized, next, activeId);
  return saved ? token : null;
}

/** Stop sharing ONE trip: drop its token and everyone it was shared with. */
export async function stopTripShare(email: string, tripId: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return false;
  // Marked revoked BEFORE the link is deleted: after the delete there is no
  // token left to look up, and the open history has to survive the link it
  // belongs to (see readShareOpens).
  if (trip.shareId) {
    await markShareRevoked(trip.shareId);
    await deleteKey(shareKey(trip.shareId));
  }
  // A traveller's own door is stopped with the trip-wide one — each is a
  // separate link with its own status, so each gets its own tombstone.
  for (const token of Object.values(trip.travelerShares ?? {})) {
    if (token) {
      await deleteKey(travelerShareKey(token));
      await deleteKey(invitePushKey(token));
      await markShareRevoked(token);
    }
  }
  for (const collaborator of readCollaborators(trip.collaborators)) {
    await removeFromSharedWith(collaborator.person, normalized);
  }
  // Push subscriptions go with it too — a device that opted in while the
  // link was live has no business still getting trip-change notifications
  // once the advisor has revoked that link. Left in place, notifySubscribers
  // (called whenever a flight-status check finds something new) would keep
  // sending to it regardless: it reads pushSubscriptions off the trip, not
  // the share token, and never itself checks whether shareId is still set.
  // The stopped tokens are remembered so the advisor can still see what
  // happened on them. Capped: this is a short history, not a log.
  const stopped = [trip.shareId, ...Object.values(trip.travelerShares ?? {})].filter(Boolean) as string[];
  const remembered = [...stopped, ...(trip.revokedShareIds ?? [])].filter((v, i, all) => all.indexOf(v) === i).slice(0, 10);
  const next = trips.map((t) =>
    t.id === tripId
      ? {
          ...t,
          shareId: undefined,
          travelerShares: {},
          travelerWalletKeys: { ...trip.travelerShares, ...trip.travelerWalletKeys },
          revokedShareIds: remembered,
          collaborators: [],
          pushSubscriptions: [],
          updatedAt: new Date().toISOString(),
        }
      : t,
  );
  return Boolean(await writeTrips(normalized, next, activeId));
}

async function upsertSharedWith(collaboratorEmail: string, entry: SharedTrip) {
  const key = sharedWithKey(collaboratorEmail);
  const list = (await readJson<SharedTrip[]>(key)) ?? [];
  const next = [entry, ...list.filter((e) => normalizeId(e.ownerEmail) !== normalizeId(entry.ownerEmail))].slice(0, 50);
  await writeJson(key, next);
}
async function removeFromSharedWith(collaboratorEmail: string, ownerEmail: string) {
  const key = sharedWithKey(collaboratorEmail);
  const list = (await readJson<SharedTrip[]>(key)) ?? [];
  const next = list.filter((e) => normalizeId(e.ownerEmail) !== normalizeId(ownerEmail));
  await writeJson(key, next);
}

/**
 * Add a person to the owner's trip, by whatever they sign in with.
 *
 * A phone number is allowed, because somebody who signed up with one has no
 * email to be added by. Only an email gets the "somebody shared a trip with
 * you" message, though — a share link is not worth a text message, and the
 * trip is waiting for them either way when they next sign in.
 */
export async function addItineraryCollaborator(ownerEmail: string, collaboratorEmail: string, role: TripRole = "viewer") {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const owner = normalizeId(ownerEmail);
  const identity = normalizeIdentity(collaboratorEmail ?? "");
  if (!identity) return { ok: false as const, error: "Enter an email address or a phone number." };
  const person = identity.value;
  if (person === owner) return { ok: false as const, error: "That's your own account." };
  const shareId = await ensureItineraryShare(owner);
  if (!shareId) return { ok: false as const, error: "Could not create the share link." };
  const data = await getAccountData(owner);
  const current = readCollaborators(data.itineraryCollaborators);
  // Sharing with somebody already on it CHANGES their role rather than adding
  // them twice — which is also how the owner demotes an editor back to a
  // viewer, so taking access away needs no separate door.
  const collaborators = current.some((c) => c.person === person)
    ? current.map((c) => (c.person === person ? { ...c, role } : c))
    : [...current, { person, role, addedAt: new Date().toISOString() }].slice(0, 50);
  await patchAccountData(owner, { itineraryCollaborators: collaborators });
  const [record] = await Promise.all([getAccountRecord(owner)]);
  await upsertSharedWith(person, { ownerEmail: owner, ownerName: record?.name, title: data.itinerary?.title || "Shared trip", shareId });
  return { ok: true as const, shareId, collaborators };
}

export async function removeItineraryCollaborator(ownerEmail: string, collaboratorEmail: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const owner = normalizeId(ownerEmail);
  const person = normalizeId(collaboratorEmail);
  const data = await getAccountData(owner);
  const collaborators = readCollaborators(data.itineraryCollaborators).filter((c) => c.person !== person);
  await patchAccountData(owner, { itineraryCollaborators: collaborators });
  await removeFromSharedWith(person, owner);
  return { ok: true as const, collaborators };
}

/** Trips other people have shared with this person (still-valid ones only). */
export async function listSharedWithMe(email: string): Promise<SharedTrip[]> {
  const list = (await readJson<SharedTrip[]>(sharedWithKey(email))) ?? [];
  const valid = await Promise.all(
    list.map(async (e): Promise<SharedTrip | null> => {
      const owner = await getShareOwnerEmail(e.shareId);
      if (!owner || normalizeId(owner) !== normalizeId(e.ownerEmail)) return null;
      const data = await getAccountData(owner);
      // Confirm the person is still a collaborator (owner may have removed
      // them) and carry what they may do, so the list can say so before it is
      // opened rather than after Save has failed.
      const role = roleOf(normalizeId(email), readCollaborators(data.itineraryCollaborators));
      if (!role) return null;
      return { ...e, title: data.itinerary?.title || e.title, role };
    }),
  );
  return valid.filter((e): e is SharedTrip => e !== null);
}

export async function toggleAccountPlace(email: string, collection: "route" | "favorites", place: SavedPlace) {
  const current = await getAccountData(email);
  const items = current[collection] ?? [];
  const exists = items.some((item) => item.id === place.id);
  const next = exists ? items.filter((item) => item.id !== place.id) : [...items, place];
  return saveAccountCollection(email, collection, next);
}

export async function updateAccountProfile(email: string, updates: { name?: string; phone?: string }) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record) return { ok: false as const, error: "Account not found." };
  const next: AccountRecord = {
    ...record,
    name: updates.name !== undefined ? updates.name.trim() || undefined : record.name,
    phone: updates.phone !== undefined ? updates.phone.trim() || undefined : record.phone,
  };
  const saved = await writeJson(accountKey(normalized), next);
  if (!saved) return { ok: false as const, error: "Could not save your changes." };
  return { ok: true as const };
}

/**
 * Set or clear the account's profile picture.
 *
 * Only the media id is stored here — the image itself lives in the media store
 * (lib/media.ts) and is served by the public /api/media route, the same way
 * every other uploaded file on the site is. Clearing passes null; the replaced
 * image stays behind in the store, unguessable and referenced by nothing,
 * because the media store deliberately has no delete and a dangling id is
 * harmless.
 */
export async function setAccountAvatar(email: string, mediaId: string | null) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record) return { ok: false as const, error: "Account not found." };
  const next: AccountRecord = { ...record, avatarMediaId: mediaId ?? undefined };
  const saved = await writeJson(accountKey(normalized), next);
  if (!saved) return { ok: false as const, error: "Could not save the picture." };
  return { ok: true as const };
}

// Move the account (and its saved data) to a new identifier — an email address
// or a phone number. It is the record key, so changing it re-keys both records
// and removes the old ones.
export async function changeAccountEmail(currentEmail: string, newEmail: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const from = normalizeId(currentEmail);
  const identity = normalizeIdentity(newEmail ?? "");
  if (!identity) return { ok: false as const, error: "Enter an email address or a phone number." };
  const to = identity.value;
  if (to === from) return { ok: true as const, email: from };
  if (await getAccountRecord(to)) {
    return {
      ok: false as const,
      error: identity.kind === "phone" ? "An account already exists for that number." : "An account already exists for that email.",
    };
  }
  const record = await getAccountRecord(from);
  if (!record) return { ok: false as const, error: "Account not found." };
  const data = await getAccountData(from);
  const moved = await writeJson(accountKey(to), {
    ...record,
    email: to,
    identityKind: identity.kind,
    phone: identity.kind === "phone" ? to : record.phone,
  });
  if (!moved) return { ok: false as const, error: "Could not update your sign-in details." };
  await writeJson(dataKey(to), data);
  await deleteKey(accountKey(from));
  await deleteKey(dataKey(from));
  return { ok: true as const, email: to };
}

export async function deleteAccount(email: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const normalized = normalizeId(email);
  await deleteKey(accountKey(normalized));
  await deleteKey(dataKey(normalized));
  return { ok: true as const };
}

/* ---- staff — a Business account's own team ------------------------------
 *
 * See data/team.ts for the model this stores, and lib/account-limits.ts for
 * staffSeats, the number this checks against. A pending invite is its own
 * short-lived key (the same shape as travelerShareKey and proposalShareKey
 * above), holding just enough to know who invited whom; accepting it writes
 * the real, lasting link onto both accounts' own records and forgets the key.
 */

function teamInviteKey(token: string) {
  return `white-glove:team-invite:${token}`;
}

function teamInviteToken() {
  return randomBytes(9).toString("base64url");
}

/** Every staff login linked to this Business account, invited or active. */
export async function listTeamMembers(ownerEmail: string): Promise<TeamMember[]> {
  const record = await getAccountRecord(normalizeId(ownerEmail));
  return readTeam(record?.team);
}

/**
 * Invite a staff login. Refused when the plan's seats are already spoken
 * for (data/team.ts's inviteProblem, checked against lib/account-limits.ts's
 * staffSeats) — an invited seat counts the same as an active one, since the
 * owner has already committed it to somebody the moment it is sent.
 *
 * Returns the token for the join link (app/team/join/[token]) — the caller's
 * job to build the actual link and get it to the person invited; this module
 * sends no mail.
 */
export async function inviteTeamMember(ownerEmail: string, memberIdentifier: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const owner = normalizeId(ownerEmail);
  const member = normalizeId(memberIdentifier);
  const record = await getAccountRecord(owner);
  if (!record) return { ok: false as const, error: "Could not find your account." };
  // An account already linked elsewhere — its own team, or somebody else's —
  // is not a login this invite may be sent to; accepting would either make
  // it a business owning a business, or move a seat out from under whoever
  // already invited it.
  if (record.team && record.teamOwnerEmail) return { ok: false as const, error: "Your own account cannot be a staff login." };
  const memberRecord = await getAccountRecord(member);
  if (memberRecord?.teamOwnerEmail && normalizeId(memberRecord.teamOwnerEmail) !== owner) {
    return { ok: false as const, error: "That account is already staff on another business." };
  }

  const plan = await getPlan(owner);
  const overrides = await getLimitOverrides();
  const limits = limitsFor(plan, overrides);
  const team = readTeam(record.team);
  const problem = inviteProblem({ email: member, ownerEmail: owner, existingTeam: team, seats: limits.staffSeats });
  if (problem) return { ok: false as const, error: problem };

  const token = teamInviteToken();
  const now = new Date().toISOString();
  const wrote = await writeJson(teamInviteKey(token), { ownerEmail: owner, memberEmail: member, createdAt: now });
  if (!wrote) return { ok: false as const, error: "Could not create the invite." };
  const nextTeam: TeamMember[] = [...team, { email: member, status: "invited", invitedAt: now, inviteToken: token }];
  const saved = await writeJson(accountKey(owner), { ...record, team: nextTeam });
  if (!saved) return { ok: false as const, error: "Could not save the invite." };
  return { ok: true as const, token };
}

/** Who a pending invite is for, or null once it has expired or been used. */
export async function getTeamInvite(token: string) {
  return readJson<{ ownerEmail: string; memberEmail: string; createdAt: string }>(teamInviteKey(token));
}

/**
 * Accept an invite — the SIGNED-IN account's own identity, never the token's
 * memberEmail, becomes the login that gets linked. The invite named who it
 * was sent to only so the owner's roster reads as something other than a
 * blank token; anybody holding the link may accept it as themselves, the
 * same as any other invite link on the site (a client form, a proposal).
 *
 * Refused for the owner's own identity (a business cannot be staff on
 * itself) and for an identity already linked elsewhere.
 */
export async function acceptTeamInvite(token: string, accepterEmail: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const invite = await getTeamInvite(token);
  if (!invite) return { ok: false as const, error: "That invite is no longer active." };
  const owner = normalizeId(invite.ownerEmail);
  const accepter = normalizeId(accepterEmail);
  if (accepter === owner) return { ok: false as const, error: "You cannot join your own business as staff." };

  const [ownerRecord, accepterRecord] = await Promise.all([getAccountRecord(owner), getAccountRecord(accepter)]);
  if (!ownerRecord) return { ok: false as const, error: "That business account no longer exists." };
  if (!accepterRecord) return { ok: false as const, error: "Could not find your account." };
  if (accepterRecord.teamOwnerEmail && normalizeId(accepterRecord.teamOwnerEmail) !== owner) {
    return { ok: false as const, error: "Your account is already staff on another business." };
  }
  if (accepterRecord.team && accepterRecord.team.length > 0) {
    return { ok: false as const, error: "A business account cannot also be a staff login." };
  }

  const now = new Date().toISOString();
  const team = readTeam(ownerRecord.team);
  // Invited under a different identifier (a phone, say, normalized
  // differently than the login they actually accept with) still fills the
  // same open seat rather than opening a second one — matched by whichever
  // entry is still pending, since a token is single-use either way.
  const nextTeam: TeamMember[] = team.some((m) => m.email === accepter)
    ? team.map((m) => (m.email === accepter ? { ...m, status: "active" as const, joinedAt: now, inviteToken: undefined } : m))
    : [...team.filter((m) => m.status !== "invited" || m.email !== invite.memberEmail), { email: accepter, status: "active" as const, invitedAt: invite.createdAt, joinedAt: now }];

  const ownerSaved = await writeJson(accountKey(owner), { ...ownerRecord, team: nextTeam });
  const accepterSaved = await writeJson(accountKey(accepter), { ...accepterRecord, teamOwnerEmail: owner });
  await deleteKey(teamInviteKey(token));
  if (!ownerSaved || !accepterSaved) return { ok: false as const, error: "Could not finish joining." };
  return { ok: true as const, ownerEmail: owner };
}

/**
 * Remove a staff login — their own account and sign-in are untouched; only
 * the link to this business is cut. They keep whatever they built while they
 * had it: nothing here deletes trips, since the trips were never theirs to
 * begin with — they were always the business's, seen through a second door.
 */
export async function removeTeamMember(ownerEmail: string, memberEmail: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const owner = normalizeId(ownerEmail);
  const member = normalizeId(memberEmail);
  const ownerRecord = await getAccountRecord(owner);
  if (!ownerRecord) return { ok: false as const, error: "Could not find your account." };
  const team = readTeam(ownerRecord.team);
  const entry = team.find((m) => m.email === member);
  if (!entry) return { ok: false as const, error: "That person is not on your team." };
  // A withdrawn invite has to kill the join link itself, not just the
  // roster row — otherwise anyone still holding /team/join/<token> could
  // accept it later and land a staff seat the owner thought they'd
  // cancelled. An active member's own token was already deleted the moment
  // they accepted (acceptTeamInvite), so this only ever fires for one still
  // pending.
  //
  // FAILS CLOSED, AND THE ORDER IS THE WHOLE POINT. The roster row is the
  // only place that token is written down, so dropping the row after a
  // failed delete would strand a live join link with nothing left to revoke
  // it by. If the key will not go, nothing else moves and the owner can try
  // again — a member who is still listed is recoverable; an unrevokable
  // invite is not.
  if (entry.status === "invited" && entry.inviteToken) {
    const revoked = await deleteKey(teamInviteKey(entry.inviteToken));
    if (!revoked) {
      return { ok: false as const, error: "Could not withdraw their invite just now. Try again in a moment." };
    }
  }

  const ownerSaved = await writeJson(accountKey(owner), { ...ownerRecord, team: team.filter((m) => m.email !== member) });
  const memberRecord = await getAccountRecord(member);
  const memberSaved = memberRecord
    ? await writeJson(accountKey(member), { ...memberRecord, teamOwnerEmail: undefined })
    : true;
  if (!ownerSaved || !memberSaved) return { ok: false as const, error: "Could not finish removing them." };
  return { ok: true as const };
}

/**
 * Whose business a signed-in login actually works against — the one seam
 * everything about running the business (trips, the pipeline, the library,
 * payments, proposals, the client inbox) should read instead of the signed-in
 * identity directly. An identity with no teamOwnerEmail is its own business,
 * same as every account before staff logins existed.
 *
 * THE OWNER'S ROSTER IS THE AUTHORITY, NOT THE MEMBER'S OWN FIELD. An earlier
 * version of this trusted teamOwnerEmail alone, on the reasoning that
 * removeTeamMember clears it in the same write that drops the roster row.
 * That reasoning was wrong: accept and remove each issue TWO independent
 * writes, so a half-failure (or a raced accept of one token by two logins)
 * can leave a login carrying teamOwnerEmail that the owner's roster does not
 * list — a staff grant over trips, payments, clients and commissions that the
 * team screen cannot revoke, because removeTeamMember refuses somebody who is
 * not on the roster.
 *
 * So the field is only a POINTER, and the owner's own roster is what decides.
 * Fails closed: a login the owner does not actively list resolves to itself,
 * which is exactly the access it had before it ever joined.
 */

/**
 * Whether this login is its own business rather than staff on somebody
 * else's — the check for the few things only an owner may do (managing the
 * team, and setting up where the money lands; see the Stripe Connect note in
 * app/api/account/payments/route.ts). Reads the same authority
 * resolveBusinessOwner does, so a login the owner no longer lists is its own
 * business again and passes this, which is correct: it is answering for
 * itself, not for anybody else.
 */
export async function isOwnBusiness(email: string): Promise<boolean> {
  return (await resolveBusinessOwner(email)) === normalizeId(email);
}

/* ---- the assistant's conversation --------------------------------------- */

/**
 * Kept beside the account rather than inside its data blob.
 *
 * The account record is read on nearly every request that touches a signed-in
 * traveler; a conversation is read by one panel on demand. Its own key keeps
 * the chat out of that hot path entirely, and means clearing it is one
 * deletion rather than a rewrite of everything else about them.
 */
function assistantKey(email: string) {
  return `white-glove:assistant-chat:${normalizeId(email)}`;
}

export async function getAssistantConversation(email: string): Promise<unknown> {
  if (!hasAccountStorage()) return null;
  return (await readJson<unknown>(assistantKey(email))) ?? null;
}

export async function saveAssistantConversation(email: string, conversation: unknown): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  return writeJson(assistantKey(email), conversation);
}

export async function clearAssistantConversation(email: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const response = await redis(`del/${encodeURIComponent(assistantKey(email))}`);
  return Boolean(response);
}


// ---- Merged from White Glove Itineraries ---------------------------------


/**
 * A best-effort distributed lease — SET NX PX. Succeeds for exactly one caller
 * across every instance for `ms`, then auto-expires so a crashed holder never
 * wedges it. Used to keep the in-process scheduler (lib/cron-scheduler.ts) from
 * running the same tick on every replica: duplicate client reminders and
 * multiplied paid flight lookups. Returns false when storage is unavailable —
 * the scheduler treats that as "skip", which is the safe side (a missed tick,
 * not a doubled send).
 */
export async function tryAcquireLease(name: string, ms: number): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const key = `white-glove:lease:${name}`;
  const token = randomBytes(8).toString("base64url");
  const res = await redis<string>(`set/${encodeURIComponent(key)}/${token}/NX/PX/${ms}`);
  return res?.result === "OK";
}


/**
 * Has this trip been started at all?
 *
 * WHY IT EXISTS. withTrips() answers "what trips does this account have",
 * and for an account still on the old single-trip shape it answers by
 * SYNTHESIZING one out of data.itinerary — which is right, because that
 * itinerary is a real trip somebody planned. For an account with nothing at
 * all it synthesizes an empty "My trip", which is also right for the planner
 * (you have to open something) and wrong for anything that counts trips: a new
 * advisor would be told they had one active trip before they had made any.
 *
 * The advisor dashboard tried to dodge that by reading data.trips directly and
 * skipping withTrips entirely. That fixed the phantom and broke the real case:
 * an account whose trip is still in the legacy slot has an empty data.trips, so
 * the dashboard showed "Start your first trip" while the planner, the pipeline
 * and every other screen showed the trip. Empty and wrong, on the one screen
 * meant to say how the business is doing.
 *
 * So: take withTrips' answer, and drop what has nothing in it. A trip with a
 * name somebody chose, a client, a date, a stop, a traveller, a proposal or a
 * balance has been started. One with none of those is the placeholder, whether
 * it was synthesized just now or saved empty months ago — and either way there
 * is nothing on it to count.
 */
export function tripIsStarted(trip: SavedTrip): boolean {
  const itinerary = trip.itinerary;
  // The one string that means "nobody has named this". emptyItinerary() puts it
  // on the title and withTrips falls back to it for the name, so a trip
  // carrying it has not been named — it has been left alone.
  const UNTITLED = "My trip";
  const named = trip.name?.trim();
  const titled = itinerary?.title?.trim();
  return Boolean(
    (named && named !== UNTITLED) ||
      (titled && titled !== UNTITLED) ||
      trip.client?.trim() ||
      trip.advisor?.trim() ||
      trip.proposal ||
      trip.balance ||
      trip.shareId ||
      itinerary?.startDate ||
      itinerary?.endDate ||
      itinerary?.flights?.length ||
      itinerary?.lodging?.length ||
      itinerary?.activities?.length ||
      itinerary?.travelers?.length ||
      trip.route?.length,
  );
}


/** One share link, and the two dates that say whether it has been used. */
export type TripLinkStatus = {
  shareId: string;
  /** "The trip link" or a traveller's name — what the advisor called it. */
  label: string;
  /** Live links can still record an open; stopped ones are frozen. */
  live: boolean;
  opens: ShareOpens;
  /**
   * The line to show, worked out on the server.
   *
   * Computed here rather than in the browser for two reasons the codebase
   * already settled: a component may not read a clock while it renders, and
   * the day shown has to be the day where the TRIP is — which needs the
   * itinerary's coordinates, and those never leave the server.
   */
  status: OpenStatus;
};


/**
 * Every door into one trip, named the way the advisor would name it.
 *
 * The trip-wide link first, then each traveller's own, then the ones that have
 * been stopped. Dates are left empty here — summarize() is synchronous and the
 * open records are separate keys; withLinkOpens() below fills them in for the
 * screens that show status, so the many callers that only want trip names pay
 * nothing for it.
 */
/** What a link shows before withLinkOpens has read its record. */
const BLANK_STATUS: OpenStatus = { text: "Not opened yet", detail: "", state: "unopened" };


function linksOf(t: SavedTrip): TripLinkStatus[] {
  const links: TripLinkStatus[] = [];
  if (t.shareId) links.push({ shareId: t.shareId, label: "The trip link", live: true, opens: {}, status: BLANK_STATUS });
  for (const [travelerId, token] of Object.entries(t.travelerShares ?? {})) {
    if (!token || token === t.shareId) continue;
    const traveler = t.itinerary?.travelers?.find((p) => p.id === travelerId);
    links.push({ shareId: token, label: traveler?.name?.trim() || "A traveller's own link", live: true, opens: {}, status: BLANK_STATUS });
  }
  for (const token of t.revokedShareIds ?? []) {
    if (!token || links.some((l) => l.shareId === token)) continue;
    links.push({ shareId: token, label: "A stopped link", live: false, opens: {}, status: BLANK_STATUS });
  }
  return links;
}


/**
 * Fill in when each link was opened, and the line that says so.
 *
 * One read per link, and only for trips that have one — an account sharing
 * nothing costs nothing. Kept out of summarize() deliberately: getTrips is
 * called by screens that only want names and dates, and none of them should
 * pay for a status they do not draw.
 */
export async function withLinkOpens(email: string, now = new Date().toISOString()): Promise<TripSummary[]> {
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  const summaries = summarize(trips, activeId);
  return Promise.all(
    summaries.map(async (summary) => {
      if (summary.links.length === 0) return summary;
      const zone = tripTimeZone(trips.find((t) => t.id === summary.id)?.itinerary);
      const links = await Promise.all(
        summary.links.map(async (link) => {
          const opens = await readShareOpens(link.shareId).catch(() => ({}) as ShareOpens);
          return { ...link, opens, status: openStatus(opens, now, zone) };
        }),
      );
      return { ...summary, links };
    }),
  );
}


/** How close two edits must be to read as one sitting. Beyond it, a fresh
 *  round of changes earns its own entry — and its own unread mark, which
 *  matters for a client whose read state is kept per alert id in their own
 *  browser rather than in the server's `acknowledged` flag. */
const CHANGE_COALESCE_MS = 30 * 60 * 1000;


/**
 * Fold a fresh plan-change into a trip's alerts. A burst of edits in one
 * sitting should read as one "Trip updated", not a wall of them — so while the
 * newest alert is a still-unseen itinerary_update from within the last
 * half-hour, this refreshes that one in place (newest wording, newest time)
 * rather than adding another. A later round of edits, or one after the
 * traveler has read this, starts a fresh entry. Alerts are stored oldest-first,
 * so the last element is the newest.
 */
function coalesceItineraryChange(
  alerts: TripAlert[],
  change: ItineraryChange,
  now: string,
  idFor: () => string,
): TripAlert[] {
  const last = alerts[alerts.length - 1];
  const recent = last ? Date.parse(now) - Date.parse(last.createdAt) < CHANGE_COALESCE_MS : false;
  if (last && last.kind === "itinerary_update" && !last.acknowledged && recent) {
    // Fold in place so a burst of edits reads as one entry, but with a FRESH
    // id. A client's read state is kept per alert id in their own browser (the
    // owner's `acknowledged` flag never reaches them), so reusing the id would
    // leave a change they made after the client already read the entry looking
    // already-seen. A new id restores the unread signal; the feed still shows
    // one line, since the old entry is dropped.
    return [...alerts.slice(0, -1), { id: idFor(), kind: "itinerary_update", title: change.title, note: change.note, targets: change.targets, createdAt: now, acknowledged: false }];
  }
  return [
    ...alerts,
    { id: idFor(), kind: "itinerary_update", title: change.title, note: change.note, targets: change.targets, createdAt: now, acknowledged: false },
  ];
}


/**
 * Merge one payment attempt into a ledger, keyed on the intent AND its outcome.
 * Returns the new payments array, or null when nothing should change. Pulled
 * out of recordPayment as pure logic so the idempotency rules can be pinned by
 * a test without a live store. See recordPayment for why the id alone is not a
 * safe key (a declined attempt and its successful retry share one intent id).
 */
export function mergePaymentRecord(existing: PaymentRecord[], record: PaymentRecord): PaymentRecord[] | null {
  const sameIntent = existing.filter((p) => p.stripePaymentIntentId === record.stripePaymentIntentId);
  // Same intent, same outcome → a retried or double-delivered webhook. No-op.
  if (sameIntent.some((p) => p.status === record.status)) return null;
  // A failure arriving after this intent already succeeded is stale — drop it.
  if (record.status === "failed" && sameIntent.some((p) => p.status === "succeeded")) return null;
  // A success supersedes any earlier failed attempt on the same intent, rather
  // than sitting behind it where paidCentsFor would never count the money.
  const kept =
    record.status === "succeeded"
      ? existing.filter((p) => !(p.stripePaymentIntentId === record.stripePaymentIntentId && p.status === "failed"))
      : existing;
  return [...kept, record];
}


/** Mark every alert on this trip read at once — what opening the Changes
 *  screen does, rather than dismissing them one by one. No-op, and reported as
 *  success, when they were all already read. */
export async function acknowledgeAllAlerts(email: string, tripId: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return false;
  if (!(trip.alerts ?? []).some((a) => !a.acknowledged)) return true;
  const nextTrips = trips.map((t) =>
    t.id === tripId
      ? { ...t, alerts: (t.alerts ?? []).map((a) => (a.acknowledged ? a : { ...a, acknowledged: true })), updatedAt: new Date().toISOString() }
      : t,
  );
  return Boolean(await writeTrips(normalized, nextTrips, activeId));
}


/** Longest a hand-sent advisor alert may be — a line or two, not an essay. */
export const ADVISOR_ALERT_MAX = 280;


/**
 * A note the advisor sends the traveler by hand — "your driver is running
 * twenty minutes late", "the museum opens an hour later than we thought". It
 * lands on the same Changes feed as everything else and, like a flight change,
 * is pushed straight to any device following the trip. Nothing a data feed
 * would ever produce; this is the one alert a person types.
 *
 * Returns the created alert, or null if it could not be stored (no trip, no
 * storage) — the caller reports that rather than pretending it was sent.
 */
export async function sendAdvisorAlert(email: string, tripId: string, text: string): Promise<TripAlert | null> {
  if (!hasAccountStorage()) return null;
  const clean = text.trim().slice(0, ADVISOR_ALERT_MAX);
  if (!clean) return null;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return null;

  const alert: TripAlert = {
    id: tripAlertId(),
    kind: "advisor_alert",
    title: "From your travel advisor",
    note: clean,
    createdAt: new Date().toISOString(),
    acknowledged: false,
  };
  const nextTrips = trips.map((t) =>
    t.id === tripId ? { ...t, alerts: [...(t.alerts ?? []), alert], updatedAt: new Date().toISOString() } : t,
  );
  if (!(await writeTrips(normalized, nextTrips, activeId))) return null;

  if (trip.pushSubscriptions?.length) {
    await notifySubscribers(normalized, tripId, [alert]).catch((error) =>
      console.error("[account-store] advisor alert push failed:", error),
    );
  }
  return alert;
}


/* ---- the advisor's OWN devices (account-level push) -----------------------
 *
 * The advisor opts in once, in their app, and is then told when a client writes
 * back on ANY of their trips. So the subscription lives on the account, not a
 * trip — one list of the advisor's devices, read whenever a client message
 * needs to reach them.
 */

/** The advisor's subscribed devices. */
export async function readAccountPushSubscriptions(email: string): Promise<PushSubscriptionRecord[]> {
  const data = await getAccountData(normalizeId(email));
  return data.pushSubscriptions ?? [];
}


/**
 * One trip's own history — proposal, form, payment and add-on events in the
 * order they should be read (most recent first). Resolves the trip the same
 * way every per-trip screen does: the one named in `?trip=` when the advisor
 * opened it from a specific trip, otherwise whichever is open on the account.
 * The advisor's own read; a client never reaches this.
 */
export async function getTripActivity(
  email: string,
  wanted?: string,
): Promise<{ tripId: string; tripName: string; activity: ActivityEntry[] } | null> {
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  const trip = wanted ? trips.find((t) => t.id === wanted) : (trips.find((t) => t.id === activeId) ?? trips[0]);
  if (!trip) return null;
  return {
    tripId: trip.id,
    tripName: trip.client?.trim() || trip.name || trip.itinerary.title || "This trip",
    activity: recentActivity(trip.activity ?? []),
  };
}


// ---- Itinerary sharing ------------------------------------------------

function shareOpensKey(shareId: string) {
  return `white-glove:share-opens:${shareId}`;
}


/**
 * WHETHER THE TRAVELLER HAS OPENED THIS LINK, kept apart from the link itself.
 *
 * Its own key rather than a field on the share record, for one reason that
 * decides the design: stopTripShare DELETES the share record, and the advisor
 * still needs to see that the client opened it twice before it was stopped. A
 * field would go with the link; this outlives it, and is where `revokedAt` is
 * written so a stopped link refuses later opens rather than merely failing to
 * receive them.
 *
 * Two timestamps. Nothing else is stored — see lib/share-opens.ts for what
 * that promise is and why it is not negotiable.
 */
export async function readShareOpens(shareId: string): Promise<ShareOpens> {
  if (!shareId) return {};
  return (await readJson<ShareOpens>(shareOpensKey(shareId))) ?? {};
}


/**
 * Record that somebody who is not the owner opened this link.
 *
 * BEST EFFORT, ALWAYS. A traveller opening their itinerary on a train must
 * never see an error because a status write failed, so every caller ignores
 * the result and this never throws. Returns false when nothing was written —
 * the link is stopped, or the store is not configured.
 */
export async function recordShareOpen(shareId: string, at = new Date().toISOString()): Promise<boolean> {
  if (!shareId || !hasAccountStorage()) return false;
  const current = await readShareOpens(shareId);
  if (!accepting(current)) return false;
  const next = withOpen(current, at);
  if (next.firstOpenedAt === current.firstOpenedAt && next.lastOpenedAt === current.lastOpenedAt) return false;
  return writeJson(shareOpensKey(shareId), next);
}


/** Freeze the record when a link is stopped. Keeps the history, takes no more. */
export async function markShareRevoked(shareId: string, at = new Date().toISOString()): Promise<void> {
  if (!shareId || !hasAccountStorage()) return;
  const current = await readShareOpens(shareId);
  if (current.revokedAt) return;
  await writeJson(shareOpensKey(shareId), withRevoked(current, at));
}

export { accountCookieName };

/** NAT-073: remember which traveler is the trip owner before redaction removes emails. */
function markOrganizerTraveler(itin: Itinerary, ownerEmail: string): Itinerary {
  const owner = ownerEmail.trim().toLowerCase();
  if (!itin.travelers?.length || !owner) return itin;
  return { ...itin, travelers: itin.travelers.map((t) => (t.id === "organizer" || t.email?.trim().toLowerCase() === owner ? { ...t, isOrganizer: true } : t)) };
}
