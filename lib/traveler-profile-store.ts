import { normalizeId, readJson, writeJson } from "@/lib/account-core";

export type TravelerLoyalty = { id: string; program: string; number: string };
export type TravelerProfile = { name: string; passportExpiry: string; loyalty: TravelerLoyalty[] };

const EMPTY: TravelerProfile = { name: "", passportExpiry: "", loyalty: [] };

function key(email: string) {
  return "white-glove:traveler-profile:" + normalizeId(email);
}

function clean(input: Partial<TravelerProfile> | null | undefined): TravelerProfile {
  const name = typeof input?.name === "string" ? input.name.trim().slice(0, 80) : "";
  const passportExpiry = typeof input?.passportExpiry === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.passportExpiry) ? input.passportExpiry : "";
  const loyalty = Array.isArray(input?.loyalty) ? input.loyalty.slice(0, 12).map((row, i) => ({
    id: typeof row?.id === "string" && row.id ? row.id.slice(0, 40) : String(i + 1),
    program: typeof row?.program === "string" ? row.program.trim().slice(0, 60) : "",
    number: typeof row?.number === "string" ? row.number.trim().slice(0, 40) : "",
  })) : [];
  return { name, passportExpiry, loyalty };
}

export async function readTravelerProfile(email: string): Promise<TravelerProfile> {
  const stored = await readJson<Partial<TravelerProfile>>(key(email)).catch(() => null);
  return stored ? clean(stored) : { ...EMPTY };
}

export async function writeTravelerProfile(email: string, input: Partial<TravelerProfile>): Promise<TravelerProfile> {
  const profile = clean(input);
  await writeJson(key(email), profile);
  return profile;
}
