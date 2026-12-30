# Testing the Localized Error Page

Preview Workers expose a safe, preview-only route that triggers Next.js `app/error.tsx` during client render without leaking any account, session, or server data:

- English: `/__wg/error-test?lang=en`
- Spanish: `/__wg/error-test?lang=es`
- Hebrew (RTL): `/__wg/error-test?lang=he`

## Production safety

- The route requires `WGI_PREVIEW_ERROR_TEST=1` inside the preview Worker's `WGI_CONFIG` secret **and** verifies the request host is not a production hostname (`whitegloveitineraries.com`, `www.whitegloveitineraries.com`, `whiteglovekoshertravel.com`, `www.whiteglovekoshertravel.com`).
- On production, requests to `/__wg/error-test` always return HTTP `404`.
