/**
 * Call-history entries in the trip chat (app 2.0.6, NAT-045 / website NAT-048). The server writes one chat row per call
 * (kind "call") with a text of "ended:<seconds>", "missed" or "declined", and sends it only to a client that asks for it
 * (X-WGI-Call-Entries: 1, see lib/trip-chat-call-entries.ts). This is the website's reading of that row, the same as the
 * app's src/lib/chat/call-entry.ts: a call that connected shows a phone icon and its length; a missed or declined call
 * shows a red phone-off icon. The row never shows the raw text, so nobody sees "ended:42".
 */
import { fill, type ChatCopy } from "@/lib/trip-page-copy";

export type CallEntry = { outcome: "ended" | "missed" | "declined"; durationMs?: number };

export function callEntry(m: { kind?: string; text?: string; durationMs?: number }): CallEntry | null {
  if (m.kind !== "call") return null;
  const text = (m.text ?? "").trim().toLowerCase();
  const ended = /^ended(?::(\d{1,6}))?$/.exec(text);
  const ms = Number.isFinite(m.durationMs) && (m.durationMs as number) > 0 ? Math.round(m.durationMs as number) : ended?.[1] ? Number(ended[1]) * 1000 : undefined;
  if (text === "missed") return { outcome: "missed" };
  if (text === "declined") return { outcome: "declined" };
  if (ms) return { outcome: "ended", durationMs: ms };
  return { outcome: "missed" };
}

/** m:ss, or h:mm:ss for an hour or more. */
export function callLength(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? h + ":" + pad(m) + ":" + pad(sec) : m + ":" + pad(sec);
}

export type CallRowModel = { connected: boolean; outcome: CallEntry["outcome"]; length: string; label: string };

/** What a call row draws, and its spoken label in the trip page's language. Null when the message is not a call row. */
export function callRowModel(message: { kind?: string; text?: string; durationMs?: number }, copy: Pick<ChatCopy, "callLasted" | "callMissed" | "callDeclined">): CallRowModel | null {
  const entry = callEntry(message);
  if (!entry) return null;
  const connected = entry.outcome === "ended" && !!entry.durationMs;
  const length = connected ? callLength(entry.durationMs!) : "";
  const label = connected ? fill(copy.callLasted, { time: length }) : entry.outcome === "declined" ? copy.callDeclined : copy.callMissed;
  return { connected, outcome: entry.outcome, length, label };
}
