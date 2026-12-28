/**
 * App 2.0.4 voice calls: LiveKit access tokens, minted on the server with Web Crypto (HS256), no SDK.
 * Keys come only from env: LIVEKIT_API_KEY, LIVEKIT_API_SECRET, LIVEKIT_URL (wss://<project>.livekit.cloud).
 * With any of them missing, calls are "not available yet" and no token is ever issued.
 */
export type LiveKitConfig = { apiKey: string; apiSecret: string; url: string };

/**
 * The free Workers plan allows 64 variables per Worker and production was at 63, so production keeps all three
 * LiveKit values in ONE secret, LIVEKIT_CONFIG = {"url","apiKey","apiSecret"} (JSON). The three separate
 * LIVEKIT_* names still work and win when set.
 */
function combinedConfig(raw: string | undefined): Partial<LiveKitConfig> {
  if (!raw?.trim()) return {};
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const pick = (k: string) => (typeof v?.[k] === "string" ? (v[k] as string) : undefined);
    return { url: pick("url"), apiKey: pick("apiKey"), apiSecret: pick("apiSecret") };
  } catch { return {}; }
}

export function liveKitConfig(env: Record<string, string | undefined> = process.env): LiveKitConfig | null {
  const combined = combinedConfig(env.LIVEKIT_CONFIG);
  const apiKey = (env.LIVEKIT_API_KEY ?? combined.apiKey)?.trim();
  const apiSecret = (env.LIVEKIT_API_SECRET ?? combined.apiSecret)?.trim();
  const url = (env.LIVEKIT_URL ?? combined.url)?.trim();
  if (!apiKey || !apiSecret || !url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "wss:" || !u.hostname.endsWith(".livekit.cloud")) return null;
  } catch { return null; }
  return { apiKey, apiSecret, url };
}

function b64url(bytes: Uint8Array | string): string {
  const raw = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let bin = "";
  for (const b of raw) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A short-lived token for one room: microphone and camera, no data, no screen share. Camera stays off until the person turns it on. */
export async function mintLiveKitToken(config: LiveKitConfig, input: { room: string; identity: string; name: string; ttlSeconds?: number; nowSeconds?: number }): Promise<{ token: string; expiresAt: string }> {
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const exp = now + (input.ttlSeconds ?? 600);
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify({
    iss: config.apiKey, sub: input.identity, name: input.name.slice(0, 80), nbf: now - 5, exp,
    video: { room: input.room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: false, canPublishSources: ["microphone", "camera"] },
  }));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(config.apiSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(header + "." + payload)));
  return { token: header + "." + payload + "." + b64url(sig), expiresAt: new Date(exp * 1000).toISOString() };
}
