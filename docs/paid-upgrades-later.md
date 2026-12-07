# Paid upgrades for later

White Glove Itineraries runs entirely on free plans until the business earns money (Avraham's rule, December 2026). This file lists the paid things we skipped because they cost money, so they're easy to pick up later. Whenever we skip something because it costs money, add it here.

Nothing on this list is approved. Each item needs Avraham's OK before anyone buys it.

| Added | What | About | What it gets us | What we do for free today |
| --- | --- | --- | --- | --- |
| 2026-12-07 | AeroDataBox paid plan (RapidAPI Pro or API.Market Pro) | About $8 a month | Full live flight status and connection alerts. It also covers AeroDataBox's commercial-use terms, which allow commercial use only on a paid plan. | The free Basic plan (400 units and 1,600 requests a month), with caching, rechecks only close to departure, one lookup per flight across trips, and a hard monthly budget guard. Past the guard, the site shows scheduled times, the minimum-connection table and a "live status unavailable" label. |
| 2026-12-07 | Cloudflare Workers Paid | $5 a month and up | It lifts the 10 ms CPU limit per request that caused the error 1102 outage, and adds more requests and cron headroom. | Prerendered public pages, edge caching with stale-while-revalidate, a smaller sitemap, and Cloudflare's free zone settings. |
| 2026-12-07 | Workers AI past the free daily allowance | Pay as you go | AI parsing of forwarded confirmation emails at volume. | Rule-based parsing of the structured data inside confirmation emails, plus the free Gemini tier. |
| 2026-12-07 | Resend paid plan | Paid tiers | More than 3,000 emails a month (sent plus received) and more than 100 a day. | Resend Free. It stops at the cap and doesn't bill. |
| 2026-12-07 | Grok Build cloud agent credits / plan upgrade | Paid plan | It would speed up coding work. The free weekly limit was hit on Dec 7, 2026. | Staying free for now. |
| 2026-12-07 | Duffel public booking (selling flights and hotels on our own site) | Duffel's per-order and search-to-book fees, plus the cost of being the seller: card payments, refunds, chargebacks and customer support | Travelers book and pay on our site, with fare conditions, seats and baggage, and bookings land in the itinerary automatically. | Avraham's choice for now: stay affiliate-only on the public site. Flight searches open Kayak or Travelpayouts, hotels open Stay22, and the partner takes the booking and payment. Duffel stays built. The booking host (book.whitegloveitineraries.com, the private agency dashboard) stays fully working for an admin session, the owner's booking password, and guest-pass sessions (password-gated, so not public). A host opened to anyone with no session is refused. The server setting `WGI_DUFFEL_PUBLIC_BOOKING` (default off) is the switch that would open it. |

## What waits on Duffel public booking

Do not build these until Duffel goes public (Avraham's OK needed first).

- F-025, passport name check against the booking.
- Duffel fare conditions inside the honest total-price panel (F-002). Use partner-provided data only until then.
- Auto-filling the itinerary from Duffel bookings (F-006). Bookings arrive by forwarded email or import instead.
- In-site flight checkout, seat and baggage selection, and the "Manage my booking" self-service for new orders.
- Duffel Stays (hotel) booking on the public site.

## Monetization later

These are ways to earn money that we'll consider once the business is ready. They aren't built and aren't approved.

| Added | What | Notes |
| --- | --- | --- |
| 2026-12-07 | Premium tier per trip | Sold on the website, not through in-app billing. All booking and purchases happen on the website. The app stays a companion itinerary with a small link back to the site. |
