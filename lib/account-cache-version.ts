import { redisPipeline } from "./account-core";

const PREFIX = "white-glove:account-cache-ver:";

function idFromKey(key: string): string | null {
  for (const prefix of ["white-glove:account-data:", "white-glove:account:"]) {
    if (key.startsWith(prefix)) return key.slice(prefix.length) || null;
  }
  return null;
}

export async function accountCacheVersion(id: string): Promise<string> {
  const rows = await redisPipeline<string | number | null>([["GET", PREFIX + id]]);
  const value = rows?.[0];
  return value == null || value === "" ? "0" : String(value);
}

function teamEmails(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const record = JSON.parse(raw) as { teamOwnerEmail?: string; team?: { email?: string }[] };
    const emails = (record.team ?? []).map((member) => member.email).filter((email): email is string => Boolean(email));
    if (record.teamOwnerEmail) emails.push(record.teamOwnerEmail);
    return emails;
  } catch {
    return [];
  }
}


const MEMBERS_PREFIX = "white-glove:account-cache-members:";

function addEmail(into: Set<string>, value: unknown) {
  if (typeof value !== "string") return;
  const email = value.trim().toLowerCase();
  if (email) into.add(email);
}

function collectTripMembers(raw: string | null): string[] {
  if (!raw) return [];
  const found = new Set<string>();
  try {
    const data = JSON.parse(raw) as {
      itineraryCollaborators?: unknown;
      trips?: { collaborators?: unknown; itinerary?: { travelers?: { email?: unknown }[] } }[];
      itinerary?: { travelers?: { email?: unknown }[] };
    };
    const trips = [...(data.trips ?? [])];
    if (data.itinerary) trips.push({ itinerary: data.itinerary, collaborators: data.itineraryCollaborators });
    for (const trip of trips) {
      for (const traveler of trip.itinerary?.travelers ?? []) addEmail(found, traveler.email);
      const collaborators = Array.isArray(trip.collaborators) ? trip.collaborators : [];
      for (const person of collaborators) {
        if (typeof person === "string") addEmail(found, person);
        else if (person && typeof person === "object") addEmail(found, (person as { person?: unknown }).person);
      }
    }
    const top = Array.isArray(data.itineraryCollaborators) ? data.itineraryCollaborators : [];
    for (const person of top) {
      if (typeof person === "string") addEmail(found, person);
      else if (person && typeof person === "object") addEmail(found, (person as { person?: unknown }).person);
    }
  } catch {
    return [];
  }
  return [...found];
}

async function sharedTripMembers(id: string): Promise<string[]> {
  const rows = await redisPipeline<unknown>([
    ["GET", "white-glove:account-data:" + id],
    ["SMEMBERS", MEMBERS_PREFIX + id],
  ]).catch(() => null);
  const current = collectTripMembers(typeof rows?.[0] === "string" ? rows[0] : null);
  const remembered = Array.isArray(rows?.[1]) ? (rows[1] as unknown[]).filter((value): value is string => typeof value === "string") : [];
  const members = [...new Set([...current, ...remembered].map((email) => email.trim().toLowerCase()).filter((email) => email && email !== id))];
  if (current.length) {
    await redisPipeline([["SADD", MEMBERS_PREFIX + id, ...current]]).catch(() => null);
  }
  return members;
}

export async function bumpAccountCacheVersion(id: string): Promise<void> {
  if (!id) return;
  const rows = await redisPipeline<string | null>([["GET", "white-glove:account:" + id]]).catch(() => null);
  const related = teamEmails(rows?.[0] ?? null).map((email) => email.trim().toLowerCase()).filter(Boolean);
  const owner = related.find((email) => email !== id && !(rows?.[0] ?? "").includes('"team"'));
  if (owner) {
    const ownerRows = await redisPipeline<string | null>([["GET", "white-glove:account:" + owner]]).catch(() => null);
    related.push(...teamEmails(ownerRows?.[0] ?? null).map((email) => email.trim().toLowerCase()));
  }
  const shared = await sharedTripMembers(id);
  const ids = [id, ...new Set([...related, ...shared].filter((email) => email && email !== id))];
  await redisPipeline(ids.map((value) => ["INCR", PREFIX + value])).catch(() => null);
}

export async function bumpAccountCacheVersionForKey(key: string): Promise<void> {
  const id = idFromKey(key);
  if (id) await bumpAccountCacheVersion(id);
}
