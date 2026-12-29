# Companion profile sync

`GET` and `PUT /api/native/v1/profile`

Auth: `Authorization: Bearer <native access token>`, verified by the same `verifyAccessToken` check as the other `/api/native/v1` identity routes. The token must come from an email sign-in, because the profile belongs to the account. A missing or invalid token is `401`. A personal-code token is also `401`.

The values live in the same store as the website traveler profile (`/api/account/traveler-profile`). A save on either side is what the other side reads.

## Body and response

```json
{
  "homeCity": "Rome",
  "homeAirport": "FCO",
  "travelers": [
    { "id": "t1", "seat": "window", "meal": "kosher" }
  ]
}
```

- `homeCity`: string, up to 80 characters.
- `homeAirport`: empty, or a 3-letter IATA code. The server uppercases it. Anything else is `400`.
- `seat`: `no-preference`, `window`, or `aisle`.
- `meal`: `no-preference`, `kosher`, `vegetarian`, `vegan`, `halal`, `gluten-free`, or `child`.
- `travelers[].id` must be a traveler on a trip this account owns, or the signed-in traveler's own id. Any other id is `400`.

`GET` returns this shape for the signed-in account only. `PUT` saves and returns the same shape with status `200`.

Responses use `Cache-Control: private, no-store`.
