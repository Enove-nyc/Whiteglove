# Add to Google Wallet (F-031)

Config lives in `WGI_CONFIG` as a `WALLET` object:

```json
{ "WALLET": { "issuerId": "3388000000023268156", "client_email": "...", "private_key": "-----BEGIN PRIVATE KEY-----..." } }
```

If that block is missing or incomplete, the button is hidden and the endpoint returns HTTP 503 `{ "error": "wallet_unavailable" }`.

## Endpoint

`GET /api/wallet/google`

Auth: `Authorization: Bearer <native access token>` when `mayUseShare` allows that token for the `share` param. If the Bearer token is absent or does not allow the trip, the signed-in account cookie `white_glove_account` or the traveler door cookie for that trip is checked. The app sends `kind=t`. Response shapes are unchanged.

Availability check (no JWT):

`GET /api/wallet/google?status=1`

- 200 `{ "available": true }`
- 503 `{ "error": "wallet_unavailable" }`

Save URL:

`GET /api/wallet/google?share=<trip share id>&item=<item id>&type=flight|lodging|activity&kind=t|i`

- 200 `{ "saveUrl": "https://pay.google.com/gp/v/save/<jwt>", "itemId": "<item id>", "type": "flight" | "lodging" | "activity" }`
- 400 when share, item or type is missing
- 401 when the caller cannot view the trip
- 404 when the trip or item is missing, or the item id is unknown
- 503 `{ "error": "wallet_unavailable" }` when Wallet is not configured

The JWT is RS256, signed in the Worker with Web Crypto. Claims: `iss` (service account email), `aud` `google`, `typ` `savetowallet`, `iat`, `origins`, and `payload` with the pass class and object.

## Publish step

Production `WGI_CONFIG` gets the `WALLET` block only at publish. Merge `issuerId`, `client_email` and `private_key` into the production config then, without printing values. Do not put the private key in `wrangler.jsonc`.

The preview keeps the block in a preview secret named `WGI_CONFIG`, so the key is not committed.

## Preview deploy

A plain `wrangler preview` drops the preview secret `WGI_CONFIG`, because `previews.vars` already defines `WGI_CONFIG` and Wrangler does not inherit a secret whose name is already a binding. Deploy the preview with `node scripts/preview-deploy-keep-wallet.mjs`, which uploads the merged `WGI_CONFIG` secret with the deployment and does not print it.
