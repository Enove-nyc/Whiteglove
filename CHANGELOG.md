# Changelog

## web/next-batch-6

- Round 5: booking terms open on the preview, the sample trip does not ask for calls, the trip summary and pinned chat pill stay readable at large text, the import control shows its name, cron refusals and the login page stay on the light path, and remaining public sentences are translated.

- G1: Visible EN / ES / עב language switch in the site header, the trip app header, and the app home. Saved language is kept, and remaining public strings for the new controls are translated.
- G2: °F / °C in Display settings. `/display` is open without signing in, and the header links to it. Forecasts follow the choice.
- G3: Home city, home airport, seat and meal on the traveler profile. Travelers who joined a trip by code get that profile on the You tab, saved in the browser.
- G3: `GET` and `PUT /api/native/v1/profile` sync that same account profile with the companion app. The route uses the existing native Bearer check. A save on the website shows in the app, and a save in the app shows on the website.
- G26: Still-to-book rows link to the affiliate `/book` search. Duffel is not used.
- G27–G30: Parity already on this preview was left in place: Continue, What changed, meeting points, missing info, contextual Ask AI, closed-day warnings, timing conflicts, travel methods, the trip summary card, the Free day label, and the welcome choices. Still-to-book links were the remaining gap on the trip screen.
- F-005: Morning email before a free-cancellation deadline, using the existing sender.
- F-036: Morning daily summary email, scheduled at 17 13 * * * on the Worker, with a handler that sends through Resend.
- Native date inputs follow the site language, including the no-JS partner search form.
- Booking-host gate requests are answered without starting Next, and the booking HMAC key is reused.
- `/display` is open without signing in. Still-to-book links open the flights or hotels search, and the gap labels use the place name. The You tab keeps the traveler profile, including on the sample trip, and Ask AI opens with that trip. Morning trip mail walks the account list and retries a failed send.

## Earlier

CHANGELOG.md was not in the repository before this batch. Earlier work is in the git history.
