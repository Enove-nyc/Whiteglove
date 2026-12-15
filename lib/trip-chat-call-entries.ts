/**
 * Call-history entries in the trip chat (app 2.0.6, NAT-045) are chat rows with kind "call" and a text of
 * "ended:<seconds>", "missed" or "declined". Only clients that know how to draw them are sent them: the Android app
 * from 2.0.6 (X-WGI-Client: native/2.0.6 or newer), or a client that asks with X-WGI-Call-Entries: 1 (the website
 * chat will, when it draws them). Older apps and the website as it is today never see these rows, so nobody gets a
 * stray "ended:42" message.
 */
import type { TripGroupMessage } from "@/lib/trip-group-store";

export const CALL_ENTRY_MIN_APP_VERSION = [2, 0, 6] as const;

/** True when this request's client should receive call-history entries. */
export function wantsCallEntries(headers: Pick<Headers, "get">): boolean {
  if (headers.get("x-wgi-call-entries") === "1") return true;
  const m = /^native\/(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?:\b|$)/.exec((headers.get("x-wgi-client") ?? "").trim());
  if (!m) return false;
  const have = [Number(m[1]), Number(m[2]), Number(m[3])];
  for (let i = 0; i < 3; i++) {
    if (have[i] !== CALL_ENTRY_MIN_APP_VERSION[i]) return have[i] > CALL_ENTRY_MIN_APP_VERSION[i];
  }
  return true;
}

export const isCallEntry = (m: Pick<TripGroupMessage, "kind">) => m.kind === "call";

/** The list without call-history entries. */
export function withoutCallEntries<T extends Pick<TripGroupMessage, "kind">>(messages: T[]): T[] {
  return messages.some(isCallEntry) ? messages.filter((m) => !isCallEntry(m)) : messages;
}
