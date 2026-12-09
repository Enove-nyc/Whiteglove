import { CALL_UNAVAILABLE } from "./trip-call-policy";

export type LiveKitConfig = { url: string; key: string; secret: string };
const enc = new TextEncoder();
function base64url(b: Uint8Array) {
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const part = (x: unknown) => base64url(enc.encode(JSON.stringify(x)));

/** Intentionally Cloud-only: Build has a hard cap and token revocation support. */
export function readCallConfig(env: Record<string, string | undefined> = process.env): LiveKitConfig | null {
  if (env.WGI_TRIP_CALLS !== "1" || !env.LIVEKIT_URL || !env.LIVEKIT_API_KEY || !env.LIVEKIT_API_SECRET) return null;
  try {
    const u = new URL(env.LIVEKIT_URL);
    if (u.protocol !== "wss:" || !/^[a-z0-9-]+\.livekit\.cloud$/.test(u.hostname) || u.port ||
      u.username || u.password || u.pathname !== "/" || u.search || u.hash) return null;
    return { url: u.origin, key: env.LIVEKIT_API_KEY, secret: env.LIVEKIT_API_SECRET };
  } catch { return null; }
}
export const roomFor = (id: string) => "wgi-call-" + id;

async function sign(config: LiveKitConfig, claims: object) {
  const data = part({ alg: "HS256", typ: "JWT" }) + "." + part(claims);
  const key = await crypto.subtle.importKey("raw", enc.encode(config.secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return data + "." + base64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data))));
}

export async function callConnection(config: LiveKitConfig, id: string, member: string, callExpiry: number, now = Date.now()) {
  const iat = Math.floor(now / 1000);
  const exp = Math.min(iat + 45, Math.floor(callExpiry / 1000));
  if (exp <= iat) throw new Error(CALL_UNAVAILABLE);
  const token = await sign(config, { iss: config.key, sub: member, iat, nbf: Math.max(0, iat - 5), exp,
    video: { room: roomFor(id), roomJoin: true, canPublish: true, canSubscribe: true,
      canPublishData: false, canPublishSources: ["microphone"] },
    roomConfig: { emptyTimeout: 30, departureTimeout: 15, maxParticipants: 2 } });
  return { url: config.url, token, expiresAt: new Date(exp * 1000).toISOString() };
}

/** End media at the provider, as well as ending signaling. No admin token leaves this module. */
export async function closeCallMedia(config: LiveKitConfig, id: string, members: string[], fetcher: typeof fetch = fetch, now = Date.now()) {
  const room = roomFor(id);
  const iat = Math.floor(now / 1000);
  const claims = { iss: config.key, sub: "wgi-call-server", iat, nbf: Math.max(0, iat - 5), exp: iat + 30 };
  const token = await sign(config, { ...claims, video: { room, roomAdmin: true } });
  const request = async (method: string, body: object, authority: string) => fetcher(config.url.replace(/^wss:/, "https:") + "/twirp/livekit.RoomService/" + method, {
    method: "POST", headers: { Authorization: "Bearer " + authority, "Content-Type": "application/json" },
    body: JSON.stringify(body), redirect: "error", cache: "no-store", signal: AbortSignal.timeout(4500),
  }).catch(() => null);
  // Revocation before DeleteRoom prevents recently signed tokens from briefly recreating a room.
  const revocations = await Promise.all(members.map(identity =>
    request("RemoveParticipant", { room, identity, revoke_token_ts: iat + 1 }, token)));
  // LiveKit requires roomCreate for DeleteRoom; keep this grant server-only.
  const deletionToken = await sign(config, { ...claims, video: { roomCreate: true } });
  const deleted = await request("DeleteRoom", { room }, deletionToken);
  return revocations.every(r => r?.ok || r?.status === 404) && (deleted?.ok || deleted?.status === 404);
}
