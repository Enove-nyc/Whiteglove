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
import { createHash } from "node:crypto";
import { fcmAccessToken, fcmConfigured, sendFcmMessage, type FcmData, type FcmSendOutcome } from "@/lib/fcm";
import { rcmd, rpipe } from "@/lib/traveler-identity";

export const PUSH_TYPES = ["chat", "update", "flight", "checkin", "changes", "hotel", "daily", "call"] as const;
export type PushType = (typeof PUSH_TYPES)[number];

export type PushSettings = {
  enabled: boolean;
  types: Record<PushType, boolean>;
  quietHours: { start: string; end: string } | null;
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

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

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
  const types = Object.fromEntries(PUSH_TYPES.map((k) => [k, (k === "daily" || k === "call") ? t[k] === true : t[k] !== false])) as Record<PushType, boolean>;
  const q = s.quietHours && typeof s.quietHours === "object" ? (s.quietHours as Record<string, unknown>) : null;
  const quietHours = q && typeof q.start === "string" && typeof q.end === "string" && HHMM.test(q.start) && HHMM.test(q.end) ? { start: q.start, end: q.end } : null;
  const zone = typeof body.timeZone === "string" && body.timeZone.length <= 64 && validTimeZone(body.timeZone) ? body.timeZone : "UTC";
  return {
    token,
    registration: {
      platform: "android",
      locale: readPushLocale(body.locale),
      timeZone: zone,
      appVersion: typeof body.appVersion === "string" ? body.appVersion.slice(0, 32) : "",
      settings: { enabled: s.enabled !== false, types, quietHours },
      share,
      updatedAt: now,
    },
  };
}

/** Is `now` inside quiet hours, on the phone's own clock? Windows may cross midnight. */
export function inQuietHours(quiet: PushSettings["quietHours"], timeZone: string, now = new Date()): boolean {
  if (!quiet || quiet.start === quiet.end) return false;
  let hhmm: string;
  try {
    hhmm = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
  } catch {
    return false;
  }
  return quiet.start < quiet.end ? hhmm >= quiet.start && hhmm < quiet.end : hhmm >= quiet.start || hhmm < quiet.end;
}

export function wantsPush(reg: PushRegistration, type: PushType, now = new Date()): boolean {
  if (!reg.settings.enabled || !reg.settings.types[type]) return false;
  return !inQuietHours(reg.settings.quietHours, reg.timeZone, now);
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
 * Who should hear about something on this trip, after settings, quiet hours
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
      if (!wantsPush(reg, type, now)) continue;
      seen.add(token);
      targets.push({ token, reg, memberId });
    }
  }
  return targets.slice(0, MAX_TOKENS_PER_SEND);
}

async function deliver(targets: PushTarget[], build: (t: PushTarget) => FcmData, collapseKey: (t: PushTarget) => string, fetcher: typeof fetch = fetch): Promise<{ sent: number; dropped: number; failed: number }> {
  const counts = { sent: 0, dropped: 0, failed: 0 };
  if (!targets.length || !fcmConfigured()) return counts;
  const access = await fcmAccessToken(fetcher);
  if (!access) return { ...counts, failed: targets.length };
  const outcomes = await Promise.all(targets.map(async (t) => [t, await sendFcmMessage(t.token, build(t), collapseKey(t), access, fetcher)] as [PushTarget, FcmSendOutcome]));
  for (const [t, outcome] of outcomes) {
    if (outcome === "sent") counts.sent += 1;
    else if (outcome === "invalid") {
      counts.dropped += 1;
      await forgetTokenEverywhere(t.token).catch(() => undefined);
    } else counts.failed += 1;
  }
  return counts;
}

const MEDIA_WORDS: Record<PushLocale, { image: string; audio: string }> = {
  en: { image: "Photo", audio: "Voice note" },
  he: { image: "תמונה", audio: "הודעה קולית" },
  es: { image: "Foto", audio: "Nota de voz" },
};

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** A new trip-group message: everyone on the trip but the sender. */
export async function notifyTripChatPush(input: {
  group: string; senderId: string; senderName: string; shareId: string;
  message: { text: string; kind?: "image" | "audio" };
}, fetcher: typeof fetch = fetch): Promise<{ sent: number; dropped: number; failed: number }> {
  if (!fcmConfigured()) return { sent: 0, dropped: 0, failed: 0 };
  const targets = await pushTargets(input.group, "chat", { exceptMemberId: input.senderId });
  return deliver(targets, (t) => {
    const share = t.reg.share || input.shareId;
    const text = input.message.kind ? MEDIA_WORDS[localeOf(t.reg)][input.message.kind] : input.message.text;
    return { type: "chat", trip: share, route: "chat", title: clip(input.senderName || "Trip chat", 120), text: clip(text, 300), rowId: "" };
  }, (t) => `chat-${t.reg.share || input.shareId}`, fetcher);
}

/**
 * The organizer changed the published trip. Throttled to one per trip per
 * 5 minutes; a change inside that window is not queued (the app shows the
 * alert list when opened anyway).
 */
export async function notifyTripUpdatePush(input: {
  group: string; shareId: string; title: string; summary: string; route?: "itinerary" | "today" | "booking"; rowId?: string; exceptMemberId?: string;
}, fetcher: typeof fetch = fetch): Promise<{ sent: number; dropped: number; failed: number; throttled?: boolean }> {
  if (!fcmConfigured()) return { sent: 0, dropped: 0, failed: 0 };
  const first = await rcmd<string | null>(["SET", K.throttle(input.group), "1", "NX", "EX", UPDATE_THROTTLE_SECONDS]);
  if (first !== "OK") return { sent: 0, dropped: 0, failed: 0, throttled: true };
  const targets = await pushTargets(input.group, "update", { exceptMemberId: input.exceptMemberId });
  const route = input.route ?? "itinerary";
  return deliver(targets, (t) => ({
    type: "update", trip: t.reg.share || input.shareId, route, title: clip(input.title, 120), text: clip(input.summary, 300),
    rowId: route === "booking" ? input.rowId ?? "" : "",
  }), (t) => `update-${t.reg.share || input.shareId}`, fetcher);
}

const CALL_WORDS: Record<PushLocale, { title: string; text: string }> = {
  en: { title: "Incoming trip call", text: "Open your trip to answer." },
  es: { title: "Llamada del viaje", text: "Abra su viaje para responder." },
  he: { title: "שיחה נכנסת מהטיול", text: "פתחו את הטיול כדי לענות." },
};

export function tripCallPushData(input: { shareId: string; callId: string; expiresAt: number; locale: PushLocale }): FcmData {
  return { type: "call", trip: input.shareId, shareId: input.shareId, route: "chat", rowId: "",
    callId: input.callId, expiresAt: new Date(input.expiresAt).toISOString(), ...CALL_WORDS[input.locale] };
}

/** Only a newly created invitation invokes this hook. No credentials or media go in a push. */
export async function notifyTripCallPush(input: { group: string; senderId: string; callId: string; expiresAt: number },
    fetcher: typeof fetch = fetch) {
  if (process.env.WGI_CALL_PUSH !== "1" || !fcmConfigured() || input.expiresAt <= Date.now()) return;
  // "call" is explicit opt-in; old registrations lack the key. The common
  // selector honors quiet hours and prevents ringing the caller's devices.
  const targets = (await pushTargets(input.group, "call", { exceptMemberId: input.senderId })).slice(0, 12);
  if (!targets.length) return;
  const access = await fcmAccessToken(fetcher);
  if (!access) return;
  await Promise.all(targets.map(async ({ token, reg }) => {
    const ttl = Math.floor((input.expiresAt - Date.now()) / 1000);
    if (!reg.share || ttl < 1) return;
    // No per-call collapse key: FCM limits how many distinct ones a device can retain.
    const result = await sendFcmMessage(token, tripCallPushData({ shareId: reg.share, callId: input.callId,
      expiresAt: input.expiresAt, locale: localeOf(reg) }), "trip-call", access, fetcher, ttl);
    if (result === "invalid") await forgetTokenEverywhere(token).catch(() => undefined);
  }));
}
