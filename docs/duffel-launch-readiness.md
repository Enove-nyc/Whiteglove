# Duffel launch readiness — December 2, 2026

> **On hold for the public site (Avraham, December 7, 2026).** Public booking goes only through the free affiliate partners: Kayak, Stay22 and Travelpayouts. Duffel must not be used for public bookings yet. book.whitegloveitineraries.com is the private agency dashboard and stays fully working: an admin session, the owner's booking password, and guest-pass sessions (password-gated, so not public) may use Duffel there. A host opened with `PRIVATE_BOOKING_PUBLIC` and no such session is refused, unless the server setting `WGI_DUFFEL_PUBLIC_BOOKING` is switched on, which it is not. Nothing below is a public-launch task until Avraham lifts this. See "Duffel public booking" in `paid-upgrades-later.md`.

The booking subdomain remains password-protected. Do not enable live hotel checkout or advertise a complete booking service until the remaining provider and operational checks are complete.

## Sources reviewed

- [Duffel Stays go-live review](https://duffel.notion.site/Duffel-Stays-Go-Live-5cdccadefdd04d7998659a7951d14cf3)
- [Stays integration](https://duffel.com/docs/guides/getting-started-with-stays)
- [Flights integration](https://duffel.com/docs/guides/getting-started-with-flights)
- [Customer card payments](https://duffel.com/docs/guides/paying-with-customer-cards)
- [Accurate final card pricing](https://duffel.com/docs/guides/getting-an-accurate-price-before-booking)
- [Order and booking response handling](https://duffel.com/docs/api/overview/response-handling/order-and-booking-creation)
- [Flight fare conditions](https://duffel.com/docs/guides/displaying-offer-and-order-conditions)
- [Flight confirmation emails](https://duffel.com/guides/handling-order-confirmation-emails)
- [Cancellation timeline](https://duffel.com/docs/guides/displaying-the-cancellation-timeline)
- [Pricing and search-to-book fees](https://duffel.com/pricing)
- [U.S. DOT ticket price disclosure](https://www.transportation.gov/individuals/aviation-consumer-protection/buying-ticket)
- [U.S. DOT refund guidance](https://www.transportation.gov/individuals/aviation-consumer-protection/refunds)

## Implemented in this release

- Flights: final card-specific price from Duffel, expiring signed price approval, price comparison at submission, flight details and baggage disclosure, supplier payment wording, and booking terms/support.
- Flight submission: a shared Redis reservation for each offer prevents a second order submission. Pending or ambiguous supplier responses are shown as requiring reconciliation. For live mode, the support inbox gets an alert, and confirmed orders trigger a separate customer receipt through the configured Itineraries email service.
- Hotel preview: password-protected search, full room rates, final quote, taxes and fees listed separately, charges due at the property, refunds and rate conditions, guest/room/date details, check-in information and terms. The test-only card checkout sends a quote to Duffel and displays the confirmed booking reference and key collection instructions if returned.
- Test-mode hotel booking is enforced server-side. No live hotel order endpoint is enabled.

## Verification and remaining acceptance work

| Requirement | Status |
| --- | --- |
| Flight and hotel API request shape, price handling, and private access guards | Mock integration tests. Actual supplier flow still needs test-account exercise. |
| Real card pricing, 3DS authentication, ticket issuance, test hotel checkout | Requires authorized Duffel test credentials / preview deployment isolated from the production live token. Use Duffel's specified test property on Henderson Island in test mode and the successful card booking room. Never use a real card to test. |
| Stays review evidence | Record search, accommodation and rates, checkout, and confirmation in test mode; submit to Duffel. |
| Business identification | The business name and support email are displayed. Set the verified business address in PRIVATE_BOOKING_BUSINESS_ADDRESS before submitting the review. |
| Stays signed order form and live activation | Must be confirmed by Duffel. Do not claim approval from the presence of an access token. |
| Card payment approval and supported supplier methods | Verify in Duffel account and test environment. |
| Asynchronous orders | Pending customer messaging and support alerts added; the signed webhook receiver can alert support once registered, and reconciliation and customer follow-up still need end-to-end verification. |
| Changes/cancellations/refunds | Support channel and policy references displayed. Confirm operational handling and test supplier cancellation/refund results; Manage my booking shows the current flight status and provides email requests for changes, cancellations and refunds. Support processes requests in Duffel. |
| Customer email delivery | Receipt code uses the existing Itineraries sender. Resend reports the business domain verified for sending. Verify inbox delivery and support alert handling with the test booking workflow. |
| Advertising | Keep password in place until validation, provider approval, verified business details, customer support readiness and any applicable legal disclosures are complete. Monitor paid search-to-book usage and rate limits before scaling traffic. |

This is an engineering readiness review, not legal or supplier certification.

## Owner acceptance steps

1. In Cloudflare Workers, set `PRIVATE_BOOKING_PREVIEW_HOST` to the exact Workers preview hostname and add `DUFFEL_TEST_ACCESS_TOKEN` as a secret on the preview. Keep the preview password and a signing secret configured. The preview accepts only a Duffel test token. The booking hostname uses `DUFFEL_ACCESS_TOKEN` unless `DUFFEL_MODE` is `test`, which forces the test token on every host and never falls back to the live token. See `docs/duffel-agent-runbook.md`.
2. Open the preview and record a flight search, price review, card verification, test booking, and **Manage my booking**. Repeat on a phone and a desktop. Try an expired quote and a declined test card, and verify that repeating submission does not create another order.
3. Search Duffel's Henderson Island test property, open the successful card-booking rate, and record search, rates, checkout and confirmation for the Stays review.
4. In the Duffel dashboard, create a test webhook targeting `https://www.whitegloveitineraries.com/api/duffel/webhook`. Save the generated secret in Cloudflare as `DUFFEL_TEST_WEBHOOK_SECRET` and use Duffel's ping. When ready, create the live webhook on the same URL, store its distinct secret as `DUFFEL_WEBHOOK_SECRET`, and subscribe to the supported events in the route. Live booking events alert the White Glove support inbox. Test events acknowledge delivery without sending email.
5. Confirm the actual booking support address, finish sandbox acceptance, and submit the Stays evidence. Validate confirmation emails and support routing before relying on them with customers.
6. When ready to open the flight booking site, set `PRIVATE_BOOKING_PUBLIC=true` in Cloudflare Workers. Removing the variable or setting it to `false` restores the password gate. Only the production booking hostname recognizes this switch. Hotel checkout stays in test mode until enabled separately.
