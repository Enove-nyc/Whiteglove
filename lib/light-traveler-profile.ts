import { accountCookieName, getAccountRecord, readSessionEmail } from "@/lib/account-core";
import { readTravelerProfile, writeTravelerProfile, type TravelerProfile } from "@/lib/traveler-profile-store";
import { sameOrigin } from "@/lib/secure-access";
import { cookieReader } from "@/lib/light-trip-api";

function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "private, no-store" } });
}

async function who(request: Request): Promise<string> {
  const email = readSessionEmail(cookieReader(request.headers.get("cookie")).get(accountCookieName())?.value);
  if (!email) return "";
  // The account record is enough to know the session still belongs to an account.
  // The trip list is not read, so a warm profile GET stays small.
  const record = await getAccountRecord(email);
  return record ? email : "";
}

/** Signed-in traveler profile, answered before Next so a cold isolate does not load the app. */
export async function serveTravelerProfile(request: Request): Promise<Response> {
  const email = await who(request);
  if (!email) return reply({ error: "Please log in first." }, 401);
  if (request.method === "GET") return reply({ profile: await readTravelerProfile(email) });
  if (!sameOrigin(request)) return reply({ error: "That request did not come from this site." }, 403);
  const body = await request.json().catch(() => null) as Partial<TravelerProfile> | null;
  if (!body || typeof body !== "object") return reply({ error: "Could not save." }, 400);
  const profile = await writeTravelerProfile(email, body);
  return reply({ ok: true, profile });
}
