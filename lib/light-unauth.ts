/**
 * Cheap refusals and redirects, answered before Next starts.
 * Same status and body as the route, without loading the Next server.
 */

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "private, no-store", ...extra },
  });
}

export function serveLightUnauth(request: Request): Response | null {
  let url: URL;
  try { url = new URL(request.url); } catch { return null; }
  const path = url.pathname;
  const cookie = request.headers.get("cookie") ?? "";
  const auth = request.headers.get("authorization") ?? "";

  if ((request.method === "GET" || request.method === "PUT") && path === "/api/native/v1/profile") {
    if (process.env.WGI_TRAVELER_CODES !== "1") return null;
    if (!/^Bearer\s+\S+$/i.test(auth)) {
      return json(
        { error: "unauthorized", message: "Sign in again." },
        401,
        { "WWW-Authenticate": 'Bearer realm="trip"', Vary: "Authorization, Cookie" },
      );
    }
  }

  if (request.method === "GET" && path === "/api/trip-group/airport-lead") {
    const code = (url.searchParams.get("code") ?? "").trim();
    if (!/^[A-Za-z0-9_-]{12,128}$/.test(code)) {
      return json({ error: "That trip code is not active.", code: "not_found" }, 404);
    }
    if (!auth && !/(?:^|;\s*)white_glove_account=/.test(cookie) && !/(?:^|;\s*)wg_/.test(cookie)) {
      return json({ error: "Sign in with the email that received your personal trip invitation, or enter your personal code." }, 401);
    }
  }

  if (request.method === "GET" && path === "/go") {
    const product = url.searchParams.get("product") || url.searchParams.get("type") || "";
    if (!product) {
      const back = request.headers.get("referer");
      const dest = back && back.startsWith(url.origin) ? back : "/";
      return Response.redirect(new URL(dest, url.origin), 302);
    }
  }

  return null;
}
