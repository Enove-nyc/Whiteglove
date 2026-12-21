/**
 * A trip id the caller sent but left empty.
 *
 * Leaving ?trip= (or a body's tripId) out means "the trip that is open", and
 * every per-trip route keeps that default. Sending it empty, as in
 * /api/account/itinerary?trip= or ?trip=%20, is a mistake by the caller: it
 * used to fall through to the open trip as well, so a leftover empty id
 * quietly read (or saved into) a different trip. Those requests get 400.
 */
export const EMPTY_TRIP_ID_ERROR = "Which trip? The trip id is empty.";

export function tripParamIsEmpty(params: URLSearchParams, name = "trip"): boolean {
  if (!params.has(name)) return false;
  return params.getAll(name).some((value) => value.trim() === "");
}

/** True when a JSON body has the field and it is an empty or blank string. */
export function tripIdFieldIsEmpty(body: unknown, name = "tripId"): boolean {
  if (!body || typeof body !== "object" || !(name in body)) return false;
  const value = (body as Record<string, unknown>)[name];
  return typeof value === "string" && value.trim() === "";
}

/**
 * Normalize a trip query/body parameter after the empty check:
 * absent or "current" means the account's open trip (undefined);
 * any other non-empty string must match an owned trip id.
 */
export function resolveTripParam(value: string | null | undefined): string | undefined {
  if (!value || value === "current") return undefined;
  return value;
}
