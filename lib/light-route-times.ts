/**
 * POST /api/route-times without starting Next (free plan: 10 ms of CPU).
 *
 * The Next route paid 400-700 ms of CPU on a preview isolate because every
 * call loaded the Next server. The answer is the same handler
 * (lib/route-times-handler.ts): isolate memory, then Redis, then OpenRouteService.
 */
import { applySiteResponseHeaders, NEXT_ROUTER_VARY } from "./response-headers";
import { hostMayUsePrerendered } from "./prerendered-front";

export function isLightRouteTimes(request: { method: string; url: string; headers: { get(name: string): string | null } }): boolean {
  if (request.method !== "POST") return false;
  let url: URL;
  try { url = new URL(request.url); } catch { return false; }
  if (url.pathname !== "/api/route-times") return false;
  return hostMayUsePrerendered(request.headers.get("host") ?? url.host);
}

export async function serveLightRouteTimes(request: Request): Promise<Response | null> {
  if (!isLightRouteTimes(request)) return null;
  const { answerRouteTimes } = await import("./route-times-handler");
  const answer = await answerRouteTimes(request);
  const headers = new Headers({ "content-type": "application/json" });
  applySiteResponseHeaders(headers);
  headers.set("vary", NEXT_ROUTER_VARY);
  if (answer.status === 200 && "cache" in answer) headers.set("x-wgi-route-cache", answer.cache);
  return new Response(JSON.stringify(answer.body), { status: answer.status, headers });
}
