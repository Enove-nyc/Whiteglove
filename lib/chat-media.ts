/**
 * Parse a chat upload's data URL into its base content type and base64 body,
 * or null when it is not a base64 data URL.
 *
 * The media type may carry parameters — Chromium's MediaRecorder produces
 * `audio/webm;codecs=opus`, and a phone's recorded video the same — so the type
 * portion is everything up to `;base64,`, and the content type we key on is the
 * part before the first parameter, lowercased. An earlier, stricter pattern
 * disallowed any `;` or `=` in the type and so rejected the whole data URL,
 * which quietly broke every voice note on Chrome and Android.
 */
export function parseChatDataUrl(dataUrl: string): { contentType: string; base64: string } | null {
  const match = /^data:([^,]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  const contentType = match[1].split(";")[0].trim().toLowerCase();
  if (!contentType) return null;
  return { contentType, base64: match[2] };
}

/**
 * The same parse without running a regular expression over the whole body.
 * A voice note's data URL is ~11 million characters; scanning it with a
 * pattern costs real CPU on a Worker, while finding ";base64," and trusting
 * the decoder (which rejects anything that is not base64) costs almost none.
 */
export function splitChatDataUrl(dataUrl: string): { contentType: string; base64: string } | null {
  if (!dataUrl.startsWith("data:")) return null;
  const marker = dataUrl.indexOf(";base64,", 5);
  if (marker < 0 || marker > 200) return null;
  const contentType = dataUrl.slice(5, marker).split(";")[0].trim().toLowerCase();
  const base64 = dataUrl.slice(marker + 8);
  if (!contentType || !base64) return null;
  return { contentType, base64 };
}

/** How many bytes a base64 body decodes to, without decoding it. */
export function decodedBase64Size(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}

/**
 * What a trip-group chat (and, for audio, the companion chat) accepts.
 * Sizes are DECODED bytes. audio/aac and audio/x-m4a are what some Android
 * recorders and pickers label an AAC-in-MP4 file; they are stored as
 * audio/mp4 so every player gets a type it knows.
 */
export const TRIP_CHAT_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
export const TRIP_CHAT_AUDIO_TYPES = new Set(["audio/mp4", "audio/webm", "audio/mpeg", "audio/ogg"]);
export const AUDIO_TYPE_ALIASES: Record<string, string> = { "audio/aac": "audio/mp4", "audio/x-m4a": "audio/mp4", "audio/m4a": "audio/mp4" };
export const TRIP_CHAT_IMAGE_BYTES = 2 * 1024 * 1024;
/** ~2 minutes of the app's 64 kbit/s AAC is ~1 MB; 2 MB leaves room, and keeps every voice note cheap to store and serve. */
export const TRIP_CHAT_AUDIO_BYTES = 2 * 1024 * 1024;
export const TRIP_CHAT_MAX_DURATION_MS = 120_000;
export const TRIP_CHAT_CAPTION_CHARS = 200;
/** Hourly media caps per chat (per member, per conversation). */
export const TRIP_CHAT_MEDIA_PER_HOUR = { image: 20, audio: 15 } as const;

export function tripChatMediaKind(contentType: string): { kind: "image" | "audio"; contentType: string; limit: number } | null {
  const type = AUDIO_TYPE_ALIASES[contentType] ?? contentType;
  if (TRIP_CHAT_IMAGE_TYPES.has(type)) return { kind: "image", contentType: type, limit: TRIP_CHAT_IMAGE_BYTES };
  if (TRIP_CHAT_AUDIO_TYPES.has(type)) return { kind: "audio", contentType: type, limit: TRIP_CHAT_AUDIO_BYTES };
  return null;
}

/**
 * A voice note's length, from the client: a whole number of milliseconds
 * clamped to 0–120000 (a header arrives as a string). Undefined when absent
 * or not a number; 0 is kept off the message.
 */
export function readDurationMs(value: unknown): number | undefined {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) return undefined;
  const ms = Math.min(TRIP_CHAT_MAX_DURATION_MS, Math.max(0, Math.round(n)));
  return ms > 0 ? ms : undefined;
}

/** A client's own id for one send, so a retry never posts twice. */
export function readClientMessageId(value: unknown): string | undefined {
  return typeof value === "string" && /^[A-Za-z0-9._:-]{6,80}$/.test(value) ? value : undefined;
}

/**
 * The address of a chat file for an <img>/<audio> on the web. `share` is the
 * trip's share id: /api/media needs it to check the viewer belongs to the
 * conversation (the cookie proves who they are, `share` says which chat).
 */
export function chatMediaUrl(mediaId: string, share?: string | null): string {
  return `/api/media?id=${encodeURIComponent(mediaId)}${share ? `&share=${encodeURIComponent(share)}` : ""}`;
}
