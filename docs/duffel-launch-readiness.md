# Duffel launch readiness — December 2, 2026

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
| Asynchronous orders | Pending customer messaging and support alerts added; signed Duffel webhook registration, reconciliation, final receipts and notifications still need end-to-end verification. |
| Changes/cancellations/refunds | Support channel and policy references displayed. Confirm operational handling and test supplier cancellation/refund results; no automated cancellation/refund action has been added. |
| Customer email delivery | Receipt code uses the existing Itineraries sender. Resend reports the business domain verified for sending. Verify inbox delivery and support alert handling with the test booking workflow. |
| Advertising | Keep password in place until validation, provider approval, verified business details, customer support readiness and any applicable legal disclosures are complete. Monitor paid search-to-book usage and rate limits before scaling traffic. |

This is an engineering readiness review, not legal or supplier certification.
