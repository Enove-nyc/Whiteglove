import { hasBookingAccess, isPreviewBookingHost } from "@/lib/private-booking";

const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "private, no-store",
  "x-robots-tag": "noindex, nofollow",
  "referrer-policy": "no-referrer",
};

function page(title: string, body: string): Response {
  return new Response(
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>" + title + "</title></head><body style=\"margin:0;background:#F7F4EE;color:#15204A;font-family:Georgia,serif\"><main style=\"max-width:40rem;margin:2rem auto;padding:1.5rem\">" + body + "</main></body></html>",
    { status: 200, headers: HEADERS },
  );
}

function termsHtml(): string {
  return "<p><a href=\"/private-booking\">← Booking search</a></p><h1>Booking information and terms</h1><p>White Glove Travel, LLC, doing business as White Glove Itineraries, arranges bookings through Duffel and participating travel suppliers.</p><h2>Prices and payment</h2><p>Your reservation is subject to availability. Review the final price, currency, flight or hotel details, and any charges due at the accommodation before authorizing payment. Duffel securely collects card details for payment to the travel supplier.</p><h2>Changes, cancellations and refunds</h2><p>Booking rules and conditions of carriage or property terms apply to your purchase. Refund eligibility and any change or cancellation fees depend on the selected fare or rate and applicable law. Contact booking support before submitting duplicate requests or making a change.</p><h2>Traveler information</h2><p>The names, contact details, and identity information you provide for booking are shared with Duffel and the relevant travel supplier to arrange and service reservations. Card number and security code are entered directly into Duffel’s payment component. You are responsible for supplying accurate details and checking passport, visa and entry requirements.</p><p><a href=\"https://duffel.com/privacy-policy\">Duffel privacy policy</a> · <a href=\"https://www.whitegloveitineraries.com/privacy\">White Glove privacy policy</a></p><h2>Booking support</h2><p>For a confirmed or pending reservation, email <a href=\"mailto:contact@whitegloveitineraries.com\">contact@whitegloveitineraries.com</a> with the reference.</p>";
}

function cookieReader(request: Request) {
  const cookie = request.headers.get("cookie") ?? "";
  return {
    headers: request.headers,
    cookies: {
      get(name: string) {
        const match = cookie.match(new RegExp("(?:^|; )" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^;]*)"));
        return match ? { value: decodeURIComponent(match[1]) } : undefined;
      },
    },
  };
}

/** Booking terms, without starting Next. The review page stays on the real screen. */
export async function serveLightBookingPages(request: Request): Promise<Response | null> {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const preview = isPreviewBookingHost(request.headers);
  if (path === "/private-booking/booking-terms" && (preview || (await hasBookingAccess(cookieReader(request))))) {
    return page("Booking information and terms", termsHtml());
  }
  return null;
}
