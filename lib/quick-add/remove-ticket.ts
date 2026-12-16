import { personalWalletScope, removePersonalDocument } from "@/lib/personal-travel-wallet";

/**
 * Removes a quick-add item's attached ticket from the Wallet everywhere it is kept.
 *
 * The ticket is saved on this device (IndexedDB). When the traveler is signed in, or came in
 * with a personal code, the Wallet also keeps a copy on the account: one R2 object under
 * wallet/<owner>/<scope>/<id>, uploaded the next time the Wallet opens. Deleting only the
 * device copy let the next Wallet sync download the account copy back.
 *
 * The account copy goes first, through DELETE /api/account/wallet, which finds the owner from
 * the session or the door cookie on the server, so a traveler can only delete their own files.
 * Then the device copy goes. If the account copy cannot be deleted, this throws and the device
 * copy stays, so the caller can put the item back (app 2.1.2, NAT-058).
 */
export async function removeTicketEverywhere(docId: string, scopeSource: string, share?: string): Promise<void> {
  const scope = await personalWalletScope(scopeSource);
  const via = share ? `&share=${encodeURIComponent(share)}` : "";
  const query = `scope=${encodeURIComponent(scope)}&id=${encodeURIComponent(docId)}${via}`;
  let account: { available?: boolean; signedIn?: boolean } | null = null;
  try {
    const response = await fetch(`/api/account/wallet?scope=${encodeURIComponent(scope)}${via}`, { cache: "no-store" });
    account = response.ok ? await response.json().catch(() => null) : null;
    if (!response.ok && response.status !== 401) throw new Error("account wallet unreachable");
  } catch {
    throw new Error("account wallet unreachable");
  }
  if (account?.available && account.signedIn) {
    const response = await fetch(`/api/account/wallet?${query}`, { method: "DELETE" });
    if (!response.ok && response.status !== 404) throw new Error("account ticket not removed");
  }
  await removePersonalDocument(docId);
}
