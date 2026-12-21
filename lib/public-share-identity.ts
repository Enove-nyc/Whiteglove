/**
 * What a shared trip page may say about its owner.
 *
 * The owner's account email is private. It must never reach a signed-out
 * visitor, in visible text or in the page's script data, and so it must never
 * be stored in the signed-out page cache either.
 */

/** The name shown as "Shared by". The display name only, never the email. */
export function sharedDisplayName(ownerName: string | null | undefined): string {
  const name = (ownerName ?? "").trim();
  // A display name that is itself an email address is not shown either.
  if (!name || name.includes("@")) return "the trip owner";
  return name;
}

/**
 * The owner value handed to the client comments panel, which uses it only to
 * decide whether the signed-in viewer may mark a comment dealt with.
 * Only the owner viewing their own trip gets it; everybody else, signed out
 * included, gets an empty string.
 */
export function commentOwnerForViewer(viewerEmail: string | null | undefined, ownerEmail: string | null | undefined): string {
  const viewer = (viewerEmail ?? "").trim().toLowerCase();
  const owner = (ownerEmail ?? "").trim().toLowerCase();
  return viewer && owner && viewer === owner ? (ownerEmail ?? "") : "";
}
