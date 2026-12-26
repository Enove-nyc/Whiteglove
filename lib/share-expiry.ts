import { readJson, writeJson, deleteKey } from "@/lib/account-core";

const key = (shareId: string) => "white-glove:share-expiry:" + shareId;

export async function readShareExpiry(shareId: string): Promise<string | null> {
  const stored = await readJson<{ until?: string }>(key(shareId)).catch(() => null);
  return stored?.until && /^\d{4}-\d{2}-\d{2}$/.test(stored.until) ? stored.until : null;
}

export async function writeShareExpiry(shareId: string, until: string | null): Promise<void> {
  if (!until) {
    await deleteKey(key(shareId)).catch(() => {});
    return;
  }
  await writeJson(key(shareId), { until });
}

export function shareExpiryPassed(until: string | null, today = new Date().toISOString().slice(0, 10)): boolean {
  return Boolean(until && until < today);
}
