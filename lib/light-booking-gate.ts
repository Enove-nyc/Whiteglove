import { BOOKING_COOKIE, createBookingSession, getBookingOrigin, hasBookingAccess } from "@/lib/private-booking";

const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "private, no-store",
  "x-robots-tag": "noindex, nofollow",
  "referrer-policy": "no-referrer",
};

function accessHtml(invalid: boolean): string {
  return "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>Private flight booking</title></head><body style=\"margin:0;background:#F6F0E6;color:#2E211A;font-family:Georgia,serif\"><main style=\"max-width:28rem;margin:3rem auto;padding:2rem;background:#FFFCF7;border:1px solid #E8DCCB;border-radius:1rem\"><h1 style=\"font-weight:400;font-size:2rem\">Private flight booking</h1><form action=\"/api/private-booking/access\" method=\"post\" style=\"display:grid;gap:1rem;margin-top:1.5rem\"><label for=\"booking-password\" style=\"font-weight:600\">Booking password</label><input id=\"booking-password\" name=\"password\" type=\"password\" required autocomplete=\"current-password\" style=\"min-height:2.75rem;padding:0 .75rem;border:1px solid #E8DCCB\">" + (invalid ? "<p role=\"alert\" style=\"color:#7f1d1d\">That password didn’t match.</p>" : "") + "<button type=\"submit\" style=\"min-height:2.75rem;background:#2E211A;color:#fff;border:0;font-weight:600\">Continue</button></form></main></body></html>";
}

/** Booking-host gate, answered without starting Next. */
export async function serveLightBookingGate(request: Request): Promise<Response | null> {
  const origin = getBookingOrigin(request.headers);
  if (!origin) return null;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (request.method === "GET" && (path === "/" || path === "/private-booking" || path === "/private-booking/access")) {
    const cookie = request.headers.get("cookie") ?? "";
    const allowed = await hasBookingAccess({
      headers: request.headers,
      cookies: { get: (name) => {
        const match = cookie.match(new RegExp("(?:^|; )" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^;]*)"));
        return match ? { value: decodeURIComponent(match[1]) } : undefined;
      } },
    });
    if (allowed && path !== "/private-booking/access") return null;
    if (allowed) return Response.redirect(new URL("/private-booking", origin), 303);
    return new Response(accessHtml(url.searchParams.get("invalid") === "1"), { status: 200, headers: PAGE_HEADERS });
  }
  if (request.method === "POST" && path === "/api/private-booking/access") {
    if (request.headers.get("origin") !== origin) return new Response(null, { status: 403 });
    const form = await request.formData().catch(() => null);
    const submitted = form?.get("password");
    const session = typeof submitted === "string" ? await createBookingSession(request.headers, submitted).catch(() => undefined) : null;
    if (!session) return Response.redirect(new URL("/private-booking/access?invalid=1", origin), 303);
    const response = new Response(null, { status: 303, headers: { location: new URL("/private-booking", origin).href, "cache-control": "private, no-store" } });
    response.headers.append("set-cookie", BOOKING_COOKIE + "=" + session.value + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" + session.maxAge);
    return response;
  }
  return null;
}
