/**
 * What a shared trip page may say about the people on it.
 *
 * No email of any person (owner, organizer, traveler or commenter) may appear
 * in signed-out or non-owner page data on share or print: not in the comments
 * panel, comment authors, votes, travelers lists or any serialized props.
 * Display names or opaque ids are used instead, with no email fallbacks.
 */

/** The name shown as "Shared by". The display name only, never the email. */
export function sharedDisplayName(ownerName: string | null | undefined): string {
  const name = (ownerName ?? "").trim();
  // A display name that is itself an email address is not shown either.
  if (!name || name.includes("@")) return "the trip owner";
  return name;
}

/** True only when the signed-in viewer is the trip owner. */
export function viewerIsOwner(viewerEmail: string | null | undefined, ownerEmail: string | null | undefined): boolean {
  const viewer = (viewerEmail ?? "").trim().toLowerCase();
  const owner = (ownerEmail ?? "").trim().toLowerCase();
  return Boolean(viewer && owner && viewer === owner);
}

type WithTravelers = { travelers?: Array<Record<string, unknown>> };

/**
 * Drop every traveler's email and phone. Used for signed-out visitors and for
 * any signed-in viewer who is not the owner.
 */
export function withoutTravelerContact<T extends WithTravelers>(itin: T): T {
  if (!Array.isArray(itin.travelers)) return itin;
  const travelers = itin.travelers.map((t) => {
    const { email: _email, phone: _phone, ...rest } = t;
    return rest;
  });
  return { ...itin, travelers };
}
