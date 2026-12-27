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

export async function bumpAccountCacheVersion(id: string): Promise<void> {
  if (!id) return;
  await redisPipeline([["INCR", PREFIX + id]]).catch(() => null);
}

export async function bumpAccountCacheVersionForKey(key: string): Promise<void> {
  const id = idFromKey(key);
  if (id) await bumpAccountCacheVersion(id);
}
