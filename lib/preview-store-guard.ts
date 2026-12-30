/**
 * Preview Redis commands may only touch keys that start with "preview:".
 * Unknown commands and keys outside that namespace fail closed.
 */
const PREFIX = "preview:";

const KEY_AT: Record<string, number[]> = {
  GET: [1], SET: [1], DEL: [1], EXISTS: [1], EXPIRE: [1], TTL: [1], PTTL: [1],
  INCR: [1], DECR: [1], GETDEL: [1], SETNX: [1], APPEND: [1], STRLEN: [1],
  HGET: [1], HSET: [1], HDEL: [1], HGETALL: [1], HKEYS: [1], HLEN: [1], HEXISTS: [1],
  LPUSH: [1], RPUSH: [1], LPOP: [1], RPOP: [1], LRANGE: [1], LLEN: [1],
  SADD: [1], SREM: [1], SMEMBERS: [1], SISMEMBER: [1],
  ZADD: [1], ZREM: [1], ZRANGE: [1], ZSCORE: [1],
  MGET: [],
};

function keyOk(value: unknown): boolean {
  return typeof value === "string" && value.startsWith(PREFIX);
}

export function previewCommandAllowed(command: unknown): boolean {
  if (!Array.isArray(command) || command.length === 0) return false;
  const name = String(command[0] ?? "").toUpperCase();
  if (name === "PING") return command.length === 1;
  if (name === "MGET" || name === "DEL" || name === "EXISTS") {
    return command.length > 1 && command.slice(1).every(keyOk);
  }
  if (name === "MSET") {
    if (command.length < 3 || (command.length - 1) % 2 !== 0) return false;
    for (let i = 1; i < command.length; i += 2) if (!keyOk(command[i])) return false;
    return true;
  }
  if (name === "SCAN") {
    const matchAt = command.findIndex((part, index) => index > 0 && String(part).toUpperCase() === "MATCH");
    if (matchAt < 0) return false;
    return keyOk(command[matchAt + 1]);
  }
  const positions = KEY_AT[name];
  if (!positions) return false;
  return positions.every((index) => keyOk(command[index]));
}

export function previewPathAllowed(path: string): boolean {
  const clean = path.replace(/^\/+/, "");
  const parts = clean.split("/").map((part) => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
  const name = (parts[0] ?? "").toUpperCase();
  if (name === "PIPELINE") return false;
  return previewCommandAllowed(parts);
}

let installed = false;

function previewStoreOn(): boolean {
  // The current preview store still uses the white-glove: keys. Enforce the
  // preview: namespace only after previews are pointed at a store that uses it.
  const raw = process.env.WGI_CONFIG || "";
  return raw.includes('"WGI_PREVIEW_NAMESPACE":"preview"') || process.env.WGI_PREVIEW_NAMESPACE === "preview";
}

function redisHost(): string | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  if (!url) return null;
  try { return new URL(url).host; } catch { return null; }
}

async function commandFromRequest(input: RequestInfo | URL, init?: RequestInit): Promise<unknown> {
  const url = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
  const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
  if (method === "GET") return url.pathname.replace(/^\//, "").split("/").map((part) => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
  let body = "";
  if (typeof init?.body === "string") body = init.body;
  else if (input instanceof Request) body = await input.clone().text();
  if (!body) return null;
  try { return JSON.parse(body); } catch { return null; }
}

export function installPreviewStoreGuard(): void {
  if (installed || !previewStoreOn()) return;
  installed = true;
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const host = redisHost();
    let target = "";
    try {
      target = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url).host;
    } catch { target = ""; }
    if (!host || target !== host) return original(input, init);
    const parsed = await commandFromRequest(input, init);
    const url = new URL(typeof input === "string" || input instanceof URL ? String(input) : input.url);
    const pipeline = url.pathname.replace(/^\//, "").toLowerCase() === "pipeline";
    let allowed = false;
    if (pipeline && Array.isArray(parsed)) allowed = parsed.length > 0 && parsed.every((command) => previewCommandAllowed(command));
    else if (Array.isArray(parsed) && typeof parsed[0] === "string") allowed = previewCommandAllowed(parsed);
    else if (Array.isArray(parsed)) allowed = false;
    else allowed = previewPathAllowed(url.pathname);
    if (!allowed) return new Response(JSON.stringify({ error: "Preview store refused a key outside preview:" }), { status: 403 });
    return original(input, init);
  }) as typeof fetch;
}
