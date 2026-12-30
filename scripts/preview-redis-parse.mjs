/** Markdown parsing and production guards for scripts/preview-redis-reset.mjs. */

export function parseStartRedisMarkdown(markdown) {
  const text = String(markdown ?? "");
  const field = (label) => {
    const match = text.match(new RegExp("\\*\\*" + label + ":\\*\\*\\s*`?([^\\s*`]+)`?", "i"))
      || text.match(new RegExp(label + ":\\s*`?([^\\s*`]+)`?", "i"));
    return match?.[1]?.trim() ?? "";
  };
  const endpoint = field("Endpoint");
  const token = field("Token");
  const id = field("ID") || field("Database ID") || field("Database");
  const expiry = field("Expiry") || field("Expires") || field("Expiration");
  const consoleUrl = (text.match(/https:\/\/console\.upstash\.com\/[^\s)]+/i) || [])[0] ?? "";
  if (!endpoint || !token) throw new Error("The Upstash reply did not include Endpoint and Token.");
  const url = endpoint.startsWith("http") ? endpoint : "https://" + endpoint.replace(/^\/+/, "");
  return { url, token, id, expiry, consoleUrl };
}

export function redisHost(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ""; }
}

export function namesProduction(value) {
  return /\bproduction\b/i.test(String(value ?? ""));
}

/**
 * @param {{ url?: string, env?: Record<string, string | undefined>, denyHosts?: string[] }} [opts]
 */
export function refuseProductionTarget({ url, env = {}, denyHosts = [] } = {}) {
  const host = redisHost(url);
  if (!host) throw new Error("The Redis URL is not a valid host.");
  const denied = new Set(
    [...denyHosts, env.WGI_PRODUCTION_REDIS_HOST, env.PRODUCTION_UPSTASH_HOST]
      .filter(Boolean)
      .map((item) => redisHost(String(item).includes("://") ? String(item) : "https://" + item)),
  );
  if (denied.has(host)) throw new Error("Refusing to use the production Redis host.");
  for (const [key, value] of Object.entries(env)) {
    if (namesProduction(key) || namesProduction(value)) {
      throw new Error("Refusing to run because an environment name or value names production.");
    }
  }
  return host;
}

export function refuseForeignWrite(targetUrl, createdUrl) {
  if (!createdUrl) throw new Error("Refusing a write before the new database exists.");
  if (redisHost(targetUrl) !== redisHost(createdUrl) || String(targetUrl).replace(/\/$/, "") !== String(createdUrl).replace(/\/$/, "")) {
    throw new Error("Refusing a write that is not to the newly created database.");
  }
}
