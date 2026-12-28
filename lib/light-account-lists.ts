import {
  accountCookieName,
  getAccountData,
  getAccountRecord,
  getShareOwnerEmail,
  normalizeId,
  readJson,
  readSessionEmail,
} from "@/lib/account-core";
import { mayBrandOwnItinerary } from "@/lib/account-limits";
import { getPlan } from "@/lib/account-plan-store";
import { describeBrand, emptyBrand, printBrandFor } from "@/lib/business-brand";
import { brandStoreAvailable, readBrand } from "@/lib/business-brand-store";
import { readTeam } from "@/data/team";
import { readCollaborators, roleOf } from "@/lib/trip-roles";
import { cookieReader } from "@/lib/light-trip-api";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function resolveBusinessOwnerLight(email: string): Promise<string> {
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record?.teamOwnerEmail) return normalized;
  const owner = normalizeId(record.teamOwnerEmail);
  if (owner === normalized) return normalized;
  const ownerRecord = await getAccountRecord(owner);
  const listedActive = readTeam(ownerRecord?.team).some((m) => m.email === normalized && m.status === "active");
  return listedActive ? owner : normalized;
}

/** GET /api/account/shared-with-me without starting Next. */
export async function serveSharedWithMeGet(request: Request): Promise<Response> {
  const cookies = cookieReader(request.headers.get("cookie"));
  const email = readSessionEmail(cookies.get(accountCookieName())?.value);
  if (!email) return json({ error: "Please log in first." }, 401);
  const record = await getAccountRecord(email);
  if (!record) return json({ error: "Please log in first." }, 401);

  const list = (await readJson<Array<{ shareId: string; ownerEmail: string; title: string; role?: string }>>(
    "white-glove:shared-with:" + normalizeId(email),
  )) ?? [];
  const valid = await Promise.all(
    list.map(async (entry) => {
      const owner = await getShareOwnerEmail(entry.shareId);
      if (!owner || normalizeId(owner) !== normalizeId(entry.ownerEmail)) return null;
      const data = await getAccountData(owner);
      const role = roleOf(normalizeId(email), readCollaborators(data.itineraryCollaborators));
      if (!role) return null;
      return { ...entry, title: data.itinerary?.title || entry.title, role };
    }),
  );
  return json({ trips: valid.filter((entry) => entry !== null) });
}

/** GET /api/account/branding without starting Next. */
export async function serveBrandingGet(request: Request): Promise<Response> {
  const cookies = cookieReader(request.headers.get("cookie"));
  const email = readSessionEmail(cookies.get(accountCookieName())?.value);
  const record = email ? await getAccountRecord(email) : null;
  if (!email || !record) {
    return json({ signedIn: false, allowed: false, brand: null, print: null });
  }
  const owner = await resolveBusinessOwnerLight(email);
  const plan = await getPlan(owner);
  const allowed = mayBrandOwnItinerary(plan);
  const stored = await readBrand(owner);
  return json({
    signedIn: true,
    allowed,
    plan,
    storeReady: brandStoreAvailable(),
    brand: stored ?? emptyBrand(owner),
    print: printBrandFor(stored, allowed),
    summary: describeBrand(stored, allowed),
  });
}
