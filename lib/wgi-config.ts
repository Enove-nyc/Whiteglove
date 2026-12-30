/**
 * One JSON variable for plain-text settings (Workers Free: 64 vars and secrets).
 *
 * WGI_CONFIG is a JSON object of string settings, for example
 * {"MEDIA_STORE":"r2","WGI_TRAVELER_CODES":"1"}.
 *
 * getWgiSetting reads a key from that object when WGI_CONFIG is present and
 * the key is there. When WGI_CONFIG is missing, invalid, or does not name the
 * key, it falls back to the old individual variable, so production keeps
 * working before and after the swap.
 *
 * The JSON is parsed once per isolate and cached until the raw string changes.
 * applyWgiConfig copies keys onto process.env only when the individual
 * variable is not already set, so existing reads keep their current value
 * while the old variables are still present, and see the JSON value after
 * those variables are removed.
 */

type EnvMap = Record<string, string | undefined>;

let cachedRaw: string | undefined;
let cachedParsed: Record<string, string> | null = null;
let cachedReady = false;

function processEnv(): EnvMap | undefined {
  return (globalThis as unknown as { process?: { env?: EnvMap } }).process?.env;
}

function parseConfig(raw: string | undefined): Record<string, string> | null {
  if (raw === undefined || raw === "") return null;
  try {
    const value = JSON.parse(raw) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) return null;
    const out: Record<string, string> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (typeof item === "string") out[key] = item;
    }
    return out;
  } catch {
    return null;
  }
}

function configObject(env?: EnvMap): Record<string, string> | null {
  const source = env ?? processEnv();
  const raw = source?.WGI_CONFIG;
  if (cachedReady && raw === cachedRaw) return cachedParsed;
  cachedRaw = raw;
  cachedParsed = parseConfig(raw);
  cachedReady = true;
  return cachedParsed;
}

/** Tests only. */
export function forgetWgiConfig(): void {
  cachedRaw = undefined;
  cachedParsed = null;
  cachedReady = false;
}

export function getWgiSetting(name: string, env?: EnvMap): string | undefined {
  const parsed = configObject(env);
  if (parsed && Object.prototype.hasOwnProperty.call(parsed, name)) return parsed[name];
  const source = env ?? processEnv();
  return source?.[name];
}

export function applyWgiConfig(env?: Record<string, unknown>): void {
  const target = processEnv();
  if (!target) return;
  if (env) {
    const raw = env.WGI_CONFIG;
    if (typeof raw === "string" && target.WGI_CONFIG === undefined) target.WGI_CONFIG = raw;
  }
  const parsed = configObject(target);
  if (!parsed) return;
  for (const [key, value] of Object.entries(parsed)) {
    if (key === "WGI_CONFIG") continue;
    if (target[key] === undefined) target[key] = value;
  }
}
