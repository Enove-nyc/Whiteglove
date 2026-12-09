export type TripCall = { id: string; state: "ringing" | "active" | "ended" | "declined"; incoming: boolean; expiresAt: string };
export type CallConnection = { url: string; token: string; expiresAt: string };
export type CallReply = { ok: true; call: TripCall | null; connection?: CallConnection };
export type CallAction = "status" | "start" | "join" | "decline" | "end";
export type CallError = "unavailable" | "busy" | "microphone" | "failed";
export type CallRequest = (action: CallAction, callId?: string) => Promise<CallReply>;
export type OpenAudio = (connection: CallConnection, gone: () => void, signal: AbortSignal) => Promise<() => void>;

export function openCall(call: TripCall | null, now = Date.now()) {
  return call && ["ringing", "active"].includes(call.state) && Date.parse(call.expiresAt) > now ? call : null;
}

export function readReply(value: unknown): CallReply {
  if (!value || typeof value !== "object" || !("ok" in value) || value.ok !== true || !("call" in value)) throw new Error("failed");
  const { call, connection } = value as CallReply;
  if (call !== null && (!call || typeof call.id !== "string" || typeof call.incoming !== "boolean" ||
      !["ringing", "active", "ended", "declined"].includes(call.state) || !Number.isFinite(Date.parse(call.expiresAt)))) throw new Error("failed");
  return { ok: true, call, connection };
}

export function audioConnection(value?: CallConnection): CallConnection {
  try {
    if (!value || typeof value.url !== "string" || typeof value.token !== "string" || !value.token ||
        !(Date.parse(value.expiresAt) > Date.now())) throw new Error();
    const url = new URL(value.url);
    if (url.protocol !== "wss:" || !url.hostname.endsWith(".livekit.cloud") || url.port || url.username || url.password) throw new Error();
    return value;
  } catch { throw new Error("unavailable"); }
}

export function callError(error: unknown): CallError {
  const e = error && typeof error === "object" ? error as { code?: string; status?: number; name?: string; message?: string } : {};
  if (e.status === 503 || e.code === "calls_unavailable" || e.message === "unavailable" || e.name === "ConnectionError") return "unavailable";
  if (e.status === 409 || e.message === "busy") return "busy";
  if (e.message === "microphone" || e.name === "NotAllowedError" || e.name === "NotFoundError") return "microphone";
  return "failed";
}
