# Duffel test and live

Private booking at book.whitegloveitineraries.com can issue a real ticket. The public site does not use Duffel. Visitors still search flights, hotels, and activities through Kayak, Stay22, and Travelpayouts.

Duffel tokens identify themselves. A test token starts with `duffel_test_`. A live token starts with `duffel_live_`. The screens never print the token. They print LIVE, TEST, BLOCKED, or UNAVAILABLE from the token that was actually selected for that request.

## Which token a request uses

`DUFFEL_ACCESS_TOKEN` is the token on the production Worker today. It is a live token.

`DUFFEL_TEST_ACCESS_TOKEN` is the test token. Create it in the Duffel dashboard under Developers, in test mode, and store it as a Cloudflare Workers secret. Do not paste a live token into this variable.

`DUFFEL_MODE` chooses the mode for a deployment:

- Unset, or any value other than `test`: only three hosts may use `DUFFEL_ACCESS_TOKEN`. They are `book.whitegloveitineraries.com`, `www.whitegloveitineraries.com`, and `admin.whitegloveitineraries.com`. This is the production default, so real bookings on the booking site keep working.
- `test` (any capitalization): every Duffel call on that deployment uses `DUFFEL_TEST_ACCESS_TOKEN` only. If that variable is missing, or if it holds a live token (including odd case such as `DUFFEL_LIVE_…` or a trailing character), Duffel is not called. The screen says BLOCKED when the test variable looks like a live token, and UNAVAILABLE when it is missing. The code does not fall back to `DUFFEL_ACCESS_TOKEN`.

Every other host is test-only even when `DUFFEL_MODE` is unset. That includes a workers.dev preview whose `PRIVATE_BOOKING_PREVIEW_HOST` was never set, localhost, and a call that has no request headers. A live token present in the environment is not sent. If `DUFFEL_ACCESS_TOKEN` itself is a test token and the test variable is empty, that test token may be used. A live value is not.

A preview does not inherit the production Worker's settings. `DUFFEL_MODE=test` saved on the Worker itself would lock book.whitegloveitineraries.com to sample fares. Put it only on previews.

`DUFFEL_MODE` is not a secret. In Wrangler 4.164.0 it belongs under `previews.vars` in `wrangler.jsonc`, which applies to preview deployments and not to the production Worker:

```
"previews": {
  "vars": {
    "DUFFEL_MODE": "test"
  }
}
```

This file is not changed here. `wrangler.jsonc` is edited with the website build.

`DUFFEL_TEST_ACCESS_TOKEN` is a secret, so it does not go in that file. Wrangler 4.164.0 (`npx wrangler preview secret --help`) takes the secret name as the key and the preview name as `--name`. `--name` defaults to the current git branch. From a checkout of this repository, on the preview's branch:

```
npx wrangler preview secret put DUFFEL_TEST_ACCESS_TOKEN --name <preview>
```

`<preview>` is the preview name, which is the git branch when you leave `--name` off. The command asks for the value. Do not put the token on the command line. It creates a new deployment of that preview only.

Cloudflare can copy the production Worker's secrets into a new preview through the Preview base config (`npx wrangler preview base-config`). `DUFFEL_ACCESS_TOKEN` may therefore be present on a preview even when nobody set it there. The host check still refuses to send a live token from any host other than book, www, and admin. Do not remove that check on the belief that a preview never sees the live secret, and do not add the live token to a preview secret or to `previews.vars`.

`PRIVATE_BOOKING_PREVIEW_HOST` still has to be the exact preview hostname before the booking pages open on that host. It does not decide which token is sent. The token rule above already refuses the live token.

The safe place to exercise the booking flow is a preview with `DUFFEL_TEST_ACCESS_TOKEN` and `DUFFEL_MODE=test`, plus the booking password and signing secret on that preview. Leave `DUFFEL_MODE` unset on production while book.whitegloveitineraries.com should keep selling real tickets.

This change does not set or rotate any Cloudflare secret.

## What the screens show

The private booking pages and the admin Duffel screens (`/admin/duffel` and the review page) show a banner at the top:

- **LIVE** — the selected token is a live token. A booking can charge a real card.
- **TEST** — the selected token is a test token. Fares are samples. A booking does not charge a real card.
- **BLOCKED** — test mode or a preview is on, and `DUFFEL_TEST_ACCESS_TOKEN` is a live token. No Duffel call is made.
- **UNAVAILABLE** — no usable token was selected. In test mode the sentence also says the live token is not used.

If you meant to test and the banner says LIVE, stop. You are on the live token.

The password page and the password-reset page do not show the banner. It appears after the gate, on the search, review, hotels, manage, and booking-terms pages, and on the admin Duffel screens.

## Where Duffel is called

Every one of these goes through the same selection. None of them reads the live token on its own.

- Flight search, price, and book (`app/api/flights/search`, `price`, and `book`). The book route also refuses a live token unless the request is on one of the three production hosts and `DUFFEL_MODE` is not `test`.
- Hotel search and the test-only hotel book route.
- The admin diagnostic at `/api/admin/duffel-test`. It used to read the live token directly. It now uses the same selection as the booking pages.
- The admin travel comparison (`/api/admin/travel/compare`), through `lib/travel/adapters/duffel-flights.ts`. It reads the request host. With no request it will not send a live token.
- The Duffel component key, the private-booking assistant, and the manage-booking page.

## Smoke test

The smoke test searches a one-way LHR–JFK fare, re-reads the offer price, and books one order with the Duffel test balance. It does not take a card. It reads only `DUFFEL_TEST_ACCESS_TOKEN`. It exits before any network call unless that value is a test token.

From a checkout of this repository, with the test token in the environment and not in the command arguments:

```
npm run duffel:test-smoke
```

The same command is `npx tsx scripts/duffel-test-smoke.ts`.

Exit 0 means Duffel confirmed a test order. The output includes the booking reference, order id, price, and offer id. Exit 2 means the guard refused to run. Exit 1 means the run failed or the order is still pending. The token is not printed. Each successful run creates one test order.

The unit tests in `tests/duffel-smoke.test.ts` cover the guard with stand-in tokens. They do not call Duffel and they do not use a live token.

## If the order is pending

A pending result means Duffel accepted the attempt or the request ended before a clear answer (HTTP 202, a supplier timeout, or an HTTP 500). The order may still ticket.

Do not run the smoke test again until the Duffel test dashboard shows a final outcome for that offer. A second run starts a new search and can create another test order. Open the dashboard in test mode and look up the offer id or the request id from the script output. Wait until that order is confirmed or failed.

The same rule applies to a booking made in the browser. The confirmation page says not to book again or pay again. For a live booking, support is emailed. For a test booking, check the Duffel test dashboard.

## If the order failed

A failed result means Duffel refused the step and no later step ran. Search and price failures submit no order. A book failure with an HTTP 4xx means Duffel rejected the order.

Read the HTTP status, the Duffel error code, and the request id in the output. Open that request in the Duffel test dashboard. Typical causes are an expired offer, a test balance currency that does not match the offer, or a route with no test fare. Fix that and run the script again. It will search for a new offer. Do not switch the token to the live one to “make it pass.”

## Production build

`npm run build:cloudflare` runs `scripts/cloudflare-build.mjs`. On the production branch `ccr-91e8849e-yfbij3` that still migrates the database, copies review packs that changed, and builds with the R2 and D1 cache. `prisma migrate deploy` only applies migrations that are not already recorded, so running it again on a database that is up to date does nothing. The pack sync writes a pack only when its hash changed. A preview branch skips both writes and does not receive the production database URL.

The production path still needs one real Workers Builds run on `ccr-91e8849e-yfbij3` after this merges. That run is what confirms `tsx` and `opennextjs-cloudflare` are on the builder's path. It was not run from this pull request.

## Free tier

This step adds no paid service. Duffel test mode and the banner are part of the existing integration. Paid ideas that were skipped on purpose are listed in `docs/paid-upgrades-later.md`. Nothing on that list is approved.
