/**
 * Device tokens for the Android app's push notifications, per traveler, and
 * the two sends the server makes with them (push-server-needs.md):
 *  - "chat": a new trip-group message, to every member but the sender;
 *  - "update": the organizer changed the published itinerary, at most one
 *    per trip per 5 minutes.
 *
 * Storage (Upstash, beside the identity keys):
 *   white-glove:fcm:reg:<group>:<memberId>  hash  token → Registration JSON
 *   white-glove:fcm:group:<group>           set   memberIds with a token
 *   white-glove:fcm:tok:<sha256(token)>     set   "<group>:<memberId>" holding it
 * The last one is what lets a dead token be deleted for ALL travelers at once.
 *
 * Everything here is best effort: a push is how somebody hears sooner, never
 * the record, so no failure here ever fails the request that triggered it.
 */
import { isTripChatChannel } from "@/lib/trip-chat-channels";
import { createHash } from "node:crypto";
import { fcmAccessToken, fcmConfigured, sendFcmMessage, type FcmData, type FcmSendOutcome } from "@/lib/fcm";
import { rcmd, rpipe } from "@/lib/traveler-identity";

export const PUSH_TYPES = ["chat", "update", "flight", "checkin", "changes", "hotel", "daily", "call"] as const;
export type PushType = (typeof PUSH_TYPES)[number];

export type PushSettings = {
  enabled: boolean;
  types: Record<PushType, boolean>;
};

/**
 * The device language the app registered. "es" (Spanish) is stored since the
 * 2.0.3 bug-fix round; anything else is kept as "en".
 */
export type PushLocale = "en" | "he" | "es";

/** "he" or "es" as sent; every other value (missing, "fr", "es-MX") is "en". */
export function readPushLocale(value: unknown): PushLocale {
  return value === "he" || value === "es" ? value : "en";
}

/** A stored registration's locale, safe for rows written before "es" existed. */
function localeOf(reg: PushRegistration): PushLocale {
  return readPushLocale(reg.locale);
}

export type PushRegistration = {
  platform: "android";
  locale: PushLocale;
  timeZone: string;
  appVersion: string;
  /** The Android versionCode the app sent (vc111 on). Null when it was missing or not a number; absent on records stored before it existed. */
  versionCode?: number | null;
  settings: PushSettings;
  /** The share id the traveler signed in through: what `trip` says in their pushes. */
  share: string;
  updatedAt: number;
};

/** Tokens nobody has refreshed in this long are forgotten. */
export const STALE_TOKEN_MS = 60 * 24 * 60 * 60 * 1000;
/** One trip update per trip per this many seconds. */
export const UPDATE_THROTTLE_SECONDS = 300;
const MAX_TOKENS_PER_SEND = 200;

const K = {
  reg: (group: string, memberId: string) => `white-glove:fcm:reg:${group}:${memberId}`,
  group: (group: string) => `white-glove:fcm:group:${group}`,
  tok: (token: string) => `white-glove:fcm:tok:${createHash("sha256").update(token).digest("hex")}`,
  throttle: (group: string) => `white-glove:fcm:update-throttle:${group}`,
};

/* ---- validating what the app sends ------------------------------------------ */

function validTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The register body, cleaned; null when it can't be used. */
export function readRegistration(body: Record<string, unknown>, share: string, now = Date.now()): { token: string; registration: PushRegistration } | null {
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (token.length < 20 || token.length > 4096 || /\s/.test(token)) return null;
  const s = body.settings && typeof body.settings === "object" ? (body.settings as Record<string, unknown>) : {};
  const t = s.types && typeof s.types === "object" ? (s.types as Record<string, unknown>) : {};
  const types = Object.fromEntries(PUSH_TYPES.map((k) => [k, t[k] !== false && (k !== "daily" || t[k] === true)])) as Record<PushType, boolean>;
  // Apps before vc111 sent types.call=false without the traveler ever choosing it: store it as on.
  const versionCode = readVersionCode(body.versionCode);
  if (types.call === false && callDefaultedOff(versionCode)) types.call = true;
  // An older app may still send settings.quietHours. Quiet hours are no longer used: the field is ignored.
  const zone = typeof body.timeZone === "string" && body.timeZone.length <= 64 && validTimeZone(body.timeZone) ? body.timeZone : "UTC";
  return {
    token,
    registration: {
      platform: "android",
      locale: readPushLocale(body.locale),
      timeZone: zone,
      appVersion: typeof body.appVersion === "string" ? body.appVersion.slice(0, 32) : "",
      versionCode,
      settings: { enabled: s.enabled !== false, types },
      share,
      updatedAt: now,
    },
  };
}

/**
 * The versionCode in a register body: a number, or a numeric string as a fallback.
 * Anything else (missing, empty, not a whole number, other types) is null.
 */
export function readVersionCode(value: unknown): number | null {
  if (typeof value === "number") return Number.isSafeInteger(value) ? value : null;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const n = Number(value.trim());
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

/** The first app build that sends the traveler's real call choice. */
export const CALL_CHOICE_VERSION_CODE = 111;

/**
 * True when versionCode is missing, invalid, or below 111. Those apps (and records stored before
 * versionCode existed) defaulted call pushes to off without the traveler choosing it. vc111 on keeps
 * what it sent, whatever appVersion says (vc111 still reports "2.0.5").
 */
export function callDefaultedOff(versionCode: unknown): boolean {
  const n = readVersionCode(versionCode);
  return n === null || n < CALL_CHOICE_VERSION_CODE;
}

export function wantsPush(reg: PushRegistration, type: PushType): boolean {
  if (!reg.settings.enabled) return false;
  // Registrations stored before vc111 still hold the old call=false default.
  if (type === "call" && reg.settings.types.call === false && callDefaultedOff(reg.versionCode)) return true;
  return reg.settings.types[type] === true;
}

/** One log line per chat or call push, with counts only: no tokens, names or email addresses. */
function logPush(kind: "chat" | "call", targets: number, counts: { sent: number; dropped: number; failed: number }, configured = true) {
  const outcome = !configured ? "sending off" : targets === 0 ? "no tokens" : "done";
  console.info("[push] " + kind + ": " + outcome + "; sent " + counts.sent + ", skipped " + counts.dropped + ", failed " + counts.failed + ", targets " + targets);
}

/* ---- the store ---------------------------------------------------------------- */

export async function registerPushToken(group: string, memberId: string, token: string, registration: PushRegistration): Promise<void> {
  await rpipe([
    ["HSET", K.reg(group, memberId), token, JSON.stringify(registration)],
    ["SADD", K.group(group), memberId],
    ["SADD", K.tok(token), `${group}:${memberId}`],
  ]);
}

export async function unregisterPushToken(group: string, memberId: string, token: string): Promise<void> {
  await rpipe([
    ["HDEL", K.reg(group, memberId), token],
    ["SREM", K.tok(token), `${group}:${memberId}`],
  ]);
  const left = await rcmd<number>(["HLEN", K.reg(group, memberId)]);
  if (left === 0) await rcmd(["SREM", K.group(group), memberId]);
}

/** FCM says this token is dead: forget it for every traveler that registered it. */
export async function forgetTokenEverywhere(token: string): Promise<void> {
  const holders = await rcmd<string[]>(["SMEMBERS", K.tok(token)]);
  const commands: (string | number)[][] = [["DEL", K.tok(token)]];
  for (const holder of holders) {
    const cut = holder.lastIndexOf(":");
    if (cut <= 0) continue;
    commands.push(["HDEL", K.reg(holder.slice(0, cut), holder.slice(cut + 1)), token]);
  }
  await rpipe(commands);
}

/** Every token one traveler registered on one trip (sign-out everywhere, revoke, data deletion). */
export async function forgetMemberTokens(group: string, memberId: string): Promise<number> {
  const tokens = await rcmd<string[]>(["HKEYS", K.reg(group, memberId)]);
  const commands: (string | number)[][] = [["DEL", K.reg(group, memberId)], ["SREM", K.group(group), memberId]];
  for (const token of tokens) commands.push(["SREM", K.tok(token), `${group}:${memberId}`]);
  await rpipe(commands);
  return tokens.length;
}

async function memberRegistrations(group: string, memberId: string): Promise<{ token: string; reg: PushRegistration }[]> {
  const flat = await rcmd<string[] | null>(["HGETALL", K.reg(group, memberId)]);
  const out: { token: string; reg: PushRegistration }[] = [];
  for (let i = 0; flat && i + 1 < flat.length; i += 2) {
    try { out.push({ token: flat[i], reg: JSON.parse(flat[i + 1]) as PushRegistration }); } catch { /* skip a damaged row */ }
  }
  return out;
}

/* ---- sending ------------------------------------------------------------------ */

export type PushTarget = { token: string; reg: PushRegistration; memberId: string };

/**
 * Who should hear about something on this trip, after settings
 * and the sender's own tokens are taken out. Stale tokens are deleted on the way.
 */
export async function pushTargets(group: string, type: PushType, options: { exceptMemberId?: string; now?: Date } = {}): Promise<PushTarget[]> {
  const now = options.now ?? new Date();
  const members = await rcmd<string[]>(["SMEMBERS", K.group(group)]);
  if (!members.length) return [];
  const senderTokens = new Set<string>();
  if (options.exceptMemberId) {
    for (const { token } of await memberRegistrations(group, options.exceptMemberId)) senderTokens.add(token);
  }
  const targets: PushTarget[] = [];
  const seen = new Set<string>();
  for (const memberId of members) {
    if (memberId === options.exceptMemberId) continue;
    for (const { token, reg } of await memberRegistrations(group, memberId)) {
      if (now.getTime() - (reg.updatedAt ?? 0) > STALE_TOKEN_MS) {
        await unregisterPushToken(group, memberId, token).catch(() => undefined);
        continue;
      }
      // The same phone signed in as the sender too: it must not ping itself.
      if (senderTokens.has(token) || seen.has(token)) continue;
      if (!wantsPush(reg, type)) continue;
      seen.add(token);
      targets.push({ token, reg, memberId });
    }
  }
  return targets.slice(0, MAX_TOKENS_PER_SEND);
}

async function deliver(targets: PushTarget[], build: (t: PushTarget) => FcmData, collapseKey: (t: PushTarget) => string, fetcher: typeof fetch = fetch, ttl: (t: PushTarget) => string | undefined = () => undefined): Promise<{ sent: number; dropped: number; failed: number }> {
  const counts = { sent: 0, dropped: 0, failed: 0 };
  if (!targets.length || !fcmConfigured()) return counts;
  const access = await fcmAccessToken(fetcher);
  if (!access) return { ...counts, failed: targets.length };
  const outcomes = await Promise.all(targets.map(async (t) => [t, await sendFcmMessage(t.token, build(t), collapseKey(t), access, fetcher, ttl(t))] as [PushTarget, FcmSendOutcome]));
  for (const [t, outcome] of outcomes) {
    if (outcome === "sent") counts.sent += 1;
    else if (outcome === "invalid") {
      counts.dropped += 1;
      await forgetTokenEverywhere(t.token).catch(() => undefined);
    } else counts.failed += 1;
  }
  return counts;
}

async function logged(kind: "chat" | "call", targets: number, work: Promise<{ sent: number; dropped: number; failed: number }>) {
  const counts = await work;
  logPush(kind, targets, counts);
  return counts;
}

const MEDIA_WORDS: Record<PushLocale, { image: string; audio: string }> = {
  en: { image: "Photo", audio: "Voice note" },
  he: { image: "תמונה", audio: "הודעה קולית" },
  es: { image: "Foto", audio: "Nota de voz" },
};

/**
 * Hide codes in a notification preview, and nothing else. The sender and the
 * rest of the text stay as written, because notifications should show who
 * wrote and what they said.
 *
 * Masked:
 * - a personal traveler code in its written form XXXX-XXXX-XX;
 * - a bare 10-character personal code (Crockford base32) that has at least
 *   one digit and one letter, so plain words and plain numbers are left alone;
 * - a trip or traveler door share id: 20 characters of letters, digits, "-"
 *   or "_" with at least one digit and one letter (also inside /i/ and /t/ links);
 * - a 6-digit one-time or login code when the text marks it as a code, for
 *   example "your code is 482913", "verification code: 482 913" or "קוד 482913".
 *
 * Other numbers stay readable: dates, room numbers, flight numbers, order
 * numbers and phone numbers are not codes.
 * Each code becomes six bullets.
 */
export function maskCodes(text: string): string {
  const MASK = "\u2022\u2022\u2022\u2022\u2022\u2022";
  const CODE_WORD = "(?:codes?|passcode|pass code|one[- ]time(?: code| password)?|otp|verification|verify|login|log[- ]in|sign[- ]in|security code|\u05e7\u05d5\u05d3|c\u00f3digo|codigo)";
  const sixDigits = new RegExp("(?<![0-9A-Za-z])" + CODE_WORD + "(?:\\s+(?:is|was|:|=|-)\\s*|\\s*[:：=]\\s*|\\s+)([0-9]{3}[ -]?[0-9]{3})(?![0-9])", "giu");
  return text
    .replace(/(?<![0-9A-Za-z])[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{2}(?![0-9A-Za-z])/gi, MASK)
    .replace(/(?<![0-9A-Za-z])(?=[0-9A-HJKMNP-TV-Z]*[0-9])(?=[0-9A-HJKMNP-TV-Z]*[A-HJKMNP-TV-Z])[0-9A-HJKMNP-TV-Z]{10}(?![0-9A-Za-z])/gi, MASK)
    .replace(/(?<![A-Za-z0-9_-])(?=[A-Za-z0-9_-]*[0-9])(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{20}(?![A-Za-z0-9_-])/g, MASK)
    .replace(sixDigits, (match, digits: string) => match.slice(0, match.length - digits.length) + MASK);
}

/** A message text as a notification shows it: codes masked, then clipped. */
function previewText(text: string, max: number): string {
  return clipPushText(maskCodes(text), max);
}
/**
 * Cut to at most `max` characters without splitting an emoji or any other
 * character outside the BMP, which a plain slice can cut in half (#569 N3).
 */
export function clipPushText(text: string, max: number): string {
  if (text.length <= max) return text;
  const points = Array.from(text);
  if (points.length <= max) return text;
  return `${points.slice(0, max - 1).join("")}…`;
}

/** A new trip-group message: everyone on the trip but the sender. */
export async function notifyTripChatPush(input: {
  group: string; senderId: string; senderName: string; shareId: string;
  /** The chat channel the message went to (general, hotels, flights, plans or a custom c + 10 hex id). */
  channel?: string;
  message: { text: string; kind?: "image" | "audio"; id?: string };
}, fetcher: typeof fetch = fetch): Promise<{ sent: number; dropped: number; failed: number }> {
  if (!fcmConfigured()) { logPush("chat", 0, { sent: 0, dropped: 0, failed: 0 }, false); return { sent: 0, dropped: 0, failed: 0 }; }
  const channel = isTripChatChannel(input.channel) ? input.channel : "general";
  const targets = await pushTargets(input.group, "chat", { exceptMemberId: input.senderId });
  return logged("chat", targets.length, deliver(targets, (t) => {
    const share = t.reg.share || input.shareId;
    const text = input.message.kind ? MEDIA_WORDS[localeOf(t.reg)][input.message.kind] : input.message.text;
    return { type: "chat", trip: share, route: "chat", channel, title: clipPushText(input.senderName || "Trip chat", 120), text: previewText(text, 300), rowId: "",
      message: previewText(text, 300), channelId: "wgi-chat",
      // App 2.1.11 (server-spec-push-2.1.11.md section 3): the structured names. title/text/message stay for older apps.
      sender: clipPushText(input.senderName || "Trip chat", 120), preview: previewText(text, 300), tag: input.message.id ? "chat-" + input.message.id : "chat-" + share + (channel === "general" ? "" : "-" + channel),
      // vc112: the message to scroll to, sent explicitly so the app need not read it from the tag.
      ...(input.message.id ? { messageId: input.message.id } : {}) };
  }, (t) => `chat-${t.reg.share || input.shareId}${channel === "general" ? "" : `-${channel}`}`, fetcher));
}

/**
 * The organizer changed the published trip. Throttled to one per trip per
 * 5 minutes; a change inside that window is not queued (the app shows the
 * alert list when opened anyway).
 */
const PICKUP_WORDS: Record<PushLocale, string> = {
  en: "Pickup time changed",
  es: "La hora de recogida cambió",
  he: "שעת האיסוף השתנתה",
};

export function pickupPushBody(locale: PushLocale, oldTime: string, newTime: string): string {
  const arrow = locale === "he" ? "\u2066←\u2069" : "→";
  return PICKUP_WORDS[locale] + ": " + oldTime + " " + arrow + " " + newTime;
}

export async function notifyTripUpdatePush(input: {
  group: string; shareId: string; title: string; summary: string; route?: "itinerary" | "today" | "booking"; rowId?: string; exceptMemberId?: string;
  pickup?: { sender: string; oldTime: string; newTime: string; itemId: string };
}, fetcher: typeof fetch = fetch): Promise<{ sent: number; dropped: number; failed: number; throttled?: boolean }> {
  if (!fcmConfigured()) return { sent: 0, dropped: 0, failed: 0 };
  if (!input.pickup) {
    const first = await rcmd<string | null>(["SET", K.throttle(input.group), "1", "NX", "EX", UPDATE_THROTTLE_SECONDS]);
    if (first !== "OK") return { sent: 0, dropped: 0, failed: 0, throttled: true };
  }
  const targets = await pushTargets(input.group, "update", { exceptMemberId: input.exceptMemberId });
  const route = input.route ?? "itinerary";
  return deliver(targets, (t): FcmData => {
    const share = t.reg.share || input.shareId;
    if (input.pickup) {
      const sender = clipPushText(input.pickup.sender || "Trip organizer", 120);
      const body = pickupPushBody(localeOf(t.reg), input.pickup.oldTime, input.pickup.newTime);
      return {
        type: "update", trip: share, route: "booking", title: sender, text: body,
        rowId: input.pickup.itemId, message: body, channelId: "wgi-trip", sender, preview: body,
        tag: "update-" + share, change: "pickup", oldTime: input.pickup.oldTime, newTime: input.pickup.newTime, itemId: input.pickup.itemId,
      };
    }
    return {
    type: "update", trip: share, route, title: clipPushText(input.title, 120), text: previewText(input.summary, 300),
    rowId: route === "booking" ? input.rowId ?? "" : "",
    message: previewText(input.summary, 300), channelId: "wgi-trip", sender: clipPushText(input.title, 120), preview: previewText(input.summary, 300), tag: "update-" + share,
  };
  }, (t) => `update-${t.reg.share || input.shareId}`, fetcher);
}

const CALL_WORDS: Record<PushLocale, string> = { en: "Trip call", he: "שיחה מהטיול", es: "Llamada del viaje" };

/** The first app build (2.0.6) that rings from native code and reads callerName instead of a notification title. */
export const CALLER_NAME_VERSION_CODE = 113;

/** True for a registration from versionCode 113 or above. Missing, invalid or lower versionCodes get the older call payload. */
export function readsCallerName(reg: PushRegistration): boolean {
  const n = readVersionCode(reg.versionCode);
  return n !== null && n >= CALLER_NAME_VERSION_CODE;
}

/**
 * The ring's data for one phone. versionCode 113 and up (app 2.0.6): DATA-ONLY with callerName and none of
 * title, text or message, so expo-notifications shows no plain copy before the app's own ringing screen.
 * Older builds (and registrations with no versionCode) keep exactly the payload they always had.
 */
export function callRingData(reg: PushRegistration, input: { shareId: string; callerName: string; callId: string; expiresAt: string }): FcmData {
  const trip = reg.share || input.shareId;
  const name = clipPushText(input.callerName || "Trip call", 120);
  if (readsCallerName(reg)) {
    return { type: "call", trip, route: "chat", callerName: name, sender: name, preview: CALL_WORDS[localeOf(reg)], callId: input.callId, expiresAt: input.expiresAt, channelId: "wgi-calls", tag: "call-" + input.callId };
  }
  return {
    type: "call", trip, route: "chat", title: name,
    text: CALL_WORDS[localeOf(reg)], rowId: "", callId: input.callId, expiresAt: input.expiresAt,
    message: CALL_WORDS[localeOf(reg)], channelId: "wgi-calls", sender: name, preview: CALL_WORDS[localeOf(reg)], tag: "call-" + input.callId,
  };
}

/** The ring is only useful for about a minute on a phone that was offline when it started (vc113 and up; older builds keep their TTL). */
const CALL_RING_TTL = "60s";

/** App 2.0.4: someone on the trip started a voice call. Rings everyone else who allows "call" pushes. */
export async function notifyTripCallPush(input: {
  group: string; callerId: string; callerName: string; shareId: string; callId: string; expiresAt: string;
}, fetcher: typeof fetch = fetch): Promise<{ sent: number; dropped: number; failed: number }> {
  if (!fcmConfigured()) { logPush("call", 0, { sent: 0, dropped: 0, failed: 0 }, false); return { sent: 0, dropped: 0, failed: 0 }; }
  const targets = await pushTargets(input.group, "call", { exceptMemberId: input.callerId });
  return logged("call", targets.length, deliver(targets, (t) => callRingData(t.reg, input),
    (t) => "call-" + (t.reg.share || input.shareId), fetcher, (t) => (readsCallerName(t.reg) ? CALL_RING_TTL : undefined)));
}

export type CallOverState = "ended" | "answered" | "declined" | "cancelled";

/**
 * vc112 "call over": a call stopped ringing for the other members (the caller cancelled, someone answered,
 * everyone declined, or it ended). DATA-ONLY, HIGH priority (sendFcmMessage), the ring's collapse_key, and
 * no title, message or text, so Android shows nothing; the app stops ringing and removes the notification.
 * expiresAt is always present (spec item 3) but never in the future: vc111 and older drop a call push whose
 * expiresAt has passed, so they ignore this instead of ringing again. channelId wgi-calls as on the ring.
 * Same settings as the ring: notifications off blocks it, and the call=false rule applies.
 */
export async function notifyTripCallOverPush(input: {
  group: string; actorId: string; shareId: string; callId: string; callState: CallOverState; expiresAt: string;
}, fetcher: typeof fetch = fetch, now = Date.now()): Promise<{ sent: number; dropped: number; failed: number }> {
  if (!fcmConfigured()) { logPush("call", 0, { sent: 0, dropped: 0, failed: 0 }, false); return { sent: 0, dropped: 0, failed: 0 }; }
  const targets = await pushTargets(input.group, "call", { exceptMemberId: input.actorId });
  const given = Date.parse(input.expiresAt);
  const expiresAt = new Date(Number.isFinite(given) && given <= now ? given : now - 1000).toISOString();
  return logged("call", targets.length, deliver(targets, (t) => ({
    type: "call", trip: t.reg.share || input.shareId, callId: input.callId, callState: input.callState,
    tag: "call-" + input.callId, expiresAt, channelId: "wgi-calls",
  }), (t) => "call-" + (t.reg.share || input.shareId), fetcher));
}

/**
 * #570: also masks a 4 to 8 digit number that the text labels as a code (door,
 * gate or access code, PIN, passcode, verification or login code, in en, es and
 * he). Applied after the production masking above; kept apart from it so merges
 * with production do not conflict.
 */
function maskCodesWithLabeled(text: string): string {
  const MASK = "••••••";
  // A 4 to 8 digit number that the text labels as a code: "door code 4821",
  // "gate code: 12345", "access code 9087", "PIN 4821", "PIN code is 4821",
  // "passcode 1234", and the Spanish and Hebrew labels (código de la puerta,
  // código de acceso, PIN, קוד דלת, קוד כניסה, קוד גישה). A bare number with no
  // label, such as 123456, stays as written.
  const LABEL_WORD =
    "(?:(?:door|gate|access|entry|building|lock|keypad|front door)\\s+)?(?:codes?|passcode|pass code|pin(?:\\s+code)?|password)" +
    "|pin" +
    "|(?:c\u00f3digo|codigo)(?:\\s+(?:de\\s+)?(?:la\\s+|el\\s+)?(?:puerta|acceso|entrada|edificio|portero))?|clave|contrase\u00f1a" +
    "|(?:ה)?קוד(?:\\s+(?:ה)?(?:דלת|כניסה|גישה|בניין|שער|מנעול))?|סיסמה";
  const labeledDigits = new RegExp(
    "(?<![0-9A-Za-z\u00c0-\u024f\u0590-\u05ff])(?:" + LABEL_WORD + ")(?:\\s+(?:is|was|es|הוא|:|=|-|#)\\s*|\\s*[:\uff1a=]\\s*|\\s+)([0-9]{4,8})(?![0-9])",
    "giu",
  );
  return maskCodesWithoutLabeled(text).replace(labeledDigits, (match, digits: string) => match.slice(0, match.length - digits.length) + MASK);
}
// Route every caller, inside and outside this module, through the #570 labeled-code
// masking. ES module exports are live bindings, so importers see the wrapped function.
const maskCodesWithoutLabeled = maskCodes;
// @ts-expect-error TS2630: a function declaration cannot be assigned to in TypeScript; at runtime it is a writable binding.
maskCodes = maskCodesWithLabeled;
void maskCodesWithoutLabeled;
