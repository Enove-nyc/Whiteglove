# Duffel test and live

Private booking at book.whitegloveitineraries.com can issue a real ticket. The public site does not use Duffel. Visitors still search flights, hotels, and activities through Kayak, Stay22, and Travelpayouts.

Duffel tokens identify themselves. A test token starts with `duffel_test_`. A live token starts with `duffel_live_`. The screens never print the token. They print LIVE, TEST, BLOCKED, or UNAVAILABLE from the token that was actually selected for that request.

## Which token a request uses

`DUFFEL_ACCESS_TOKEN` is the token on the production Worker today. It is a live token.

`DUFFEL_TEST_ACCESS_TOKEN` is the test token. Create it in the Duffel dashboard under Developers, in test mode, and store it as a Cloudflare Workers secret. Do not paste a live token into this variable.

`DUFFEL_MODE` chooses the mode for a deployment:

- Unset, or any value other than `test`: the booking hostname and the admin Duffel screens use `DUFFEL_ACCESS_TOKEN`. This is the production default, so real bookings keep working.
- `test` (any capitalization): every Duffel call on that deployment uses `DUFFEL_TEST_ACCESS_TOKEN` only. If that variable is missing, or if it holds a live token, Duffel is not called. The code does not fall back to `DUFFEL_ACCESS_TOKEN`.

A booking preview is test-only even when `DUFFEL_MODE` is unset. Set `PRIVATE_BOOKING_PREVIEW_HOST` to the exact `*.workers.dev` preview hostname. The preview uses `DUFFEL_TEST_ACCESS_TOKEN`. If that secret is empty and `DUFFEL_ACCESS_TOKEN` itself is a test token, the preview may use that test token. It never uses a live token. A live value in `DUFFEL_TEST_ACCESS_TOKEN` blocks the preview.

The safe place to exercise the booking flow is a preview with `DUFFEL_TEST_ACCESS_TOKEN` set, or any deployment with `DUFFEL_MODE=test`. Leave `DUFFEL_MODE` unset on production while book.whitegloveitineraries.com should keep selling real tickets.

This change does not set or rotate any Cloudflare secret.

## What the screens show

The private booking pages and the admin Duffel screens (`/admin/duffel` and the review page) show a banner at the top:

- **LIVE** — the selected token is a live token. A booking can charge a real card.
- **TEST** — the selected token is a test token. Fares are samples. A booking does not charge a real card.
- **BLOCKED** — test mode or a preview is on, and `DUFFEL_TEST_ACCESS_TOKEN` is a live token. No Duffel call is made.
- **UNAVAILABLE** — no usable token was selected. In test mode the sentence also says the live token is not used.

If you meant to test and the banner says LIVE, stop. You are on the live token.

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

## Free tier

This step adds no paid service. Duffel test mode and the banner are part of the existing integration. Paid ideas that were skipped on purpose are listed in `docs/paid-upgrades-later.md`. Nothing on that list is approved.
