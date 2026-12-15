# App 2.0.3 server side: chat media, members-only media, push, data deletion

Answers to `chat-attachments-api-needs.md` (needs 1–7) and `push-server-needs.md`.
Live on the preview of `preview/signin-2.0.3` only; nothing here is on production.
All routes answer `Cache-Control: private, no-store`.

## 1. Sending a photo or voice note

Auth for every send: account cookie (website), `Authorization: Bearer <traveler access token>` (app), or a personal-code door cookie. Same membership rules as text.

The server never decodes audio. Voice notes go **only** as a raw upload (1a); photos should use it too. Base64 JSON (1b) stays for small photos only.

### 1a. `POST /api/trip-group/media` — raw bytes (all voice notes; preferred for photos)

```http
POST /api/trip-group/media
Authorization: Bearer <traveler access token>
Content-Type: audio/mp4
Content-Length: 231456
X-WGI-Trip: <trip shareId>
X-WGI-Channel: general
X-WGI-Client-Message-Id: <6–80 chars [A-Za-z0-9._:-]>
X-WGI-Duration-Ms: 14000
X-WGI-Caption: <percent-encoded UTF-8, optional, ≤200 characters>

<the file bytes, unencoded>
```

- `Content-Type`: `image/jpeg`, `image/png`, `image/webp`, `audio/mp4`, `audio/webm`, `audio/mpeg`, `audio/ogg`. `audio/aac`, `audio/x-m4a` and `audio/m4a` are accepted and stored as `audio/mp4`. Parameters such as `;codecs=opus` are ignored.
- `Content-Length` is **required** (no chunked uploads): photos ≤ 2 MB, voice notes ≤ 2 MB (2,097,152 bytes; about 2 minutes of the app's AAC). Type and size are checked from the headers before the body is read; the body is streamed straight to R2, and a body that doesn't match `Content-Length` is rejected without posting.
- `X-WGI-Trip` is the `code` the chat uses. `X-WGI-Channel` defaults to `general`.
- `X-WGI-Duration-Ms`: whole milliseconds from the client, clamped to 0–120000 (`999999` → `120000`); voice notes only; `0`, missing or unreadable → no `durationMs` on the message.
- `X-WGI-Caption`: `encodeURIComponent(caption)`.
- `X-WGI-Client-Message-Id`: see duplicates below. Send the same id on every retry of one message.
- A browser sending this must be same-origin (cross-site → `403`); the app (no `Origin`) is unaffected.

### 1b. `POST /api/trip-group` `action: "send"` — JSON (text; small photos only)

```json
{ "code": "<trip shareId>", "action": "send", "channel": "general",
  "dataUrl": "data:image/jpeg;base64,…", "text": "<caption ≤200, optional>",
  "clientMessageId": "<6–80 chars [A-Za-z0-9._:-]>" }
```

- `dataUrl` photos only (`image/jpeg|png|webp`, ≤ 2 MB **decoded**). An audio `dataUrl` → `400 media_type` "Send voice notes as a raw upload to /api/trip-group/media."
- Text: `text` 1–2,000 characters, no `dataUrl` (unchanged). `clientMessageId` works for text too.
- Body cap: ~2.8 MB with a `dataUrl`, 6,000 characters without.

### Response (both), `200`

```json
{ "messages": [ { "id": "<uuid>", "memberId": "…", "name": "Sarah", "at": "<ISO>", "channel": "general",
                  "kind": "image" | "audio", "mediaId": "m-…", "text": "<caption or empty>", "durationMs": 14000 } ],
  "member": { "id": "…", "name": "…" }, "names": { "<memberId>": "<name>" } }
```

`messages` is the channel's latest messages, newest last. Text messages have no `kind`. Media is stored in R2 (`MEDIA`), private to the trip's chat group; fetch it with §2.

**Duplicates:** a repeated `clientMessageId` from the same member on the same trip (kept 2 days) posts nothing, stores nothing and returns `200 {messages, member, names, duplicate: true, messageId: "<the original id>"}`; `messages` is the channel the original went to.

### Errors (`{error, code}`)

| status | code | when |
|---|---|---|
| 400 | `media_type` | type not listed above; an audio `dataUrl` on 1b; an unreadable data URL; an empty body |
| 411 | `length_required` | 1a without a valid `Content-Length` |
| 413 | `media_too_large` | over 2 MB (photo or voice note), or the 1b body over ~2.8 MB |
| 429 | `rate_limited` | 20 photos or 15 voice notes per hour per member per trip chat; or 40 sends/min |
| 503 | `media_unavailable` | no private store connected, the file could not be saved, or the chat could not be reached ("Nothing was sent; please try again.") |
| 401 / 403 / 404 / 410 | (identity codes) | sign-in missing, expired, revoked, or not on this trip — unchanged from text; `404 {channelGone: true}` for a removed channel |

## 2. `GET /api/media?id=<mediaId>&share=<trip shareId>`

- Chat files stored since this branch (both chats) carry their conversation and are served only to its members: Bearer, account cookie or door cookie, on the trip named by `share` (the web passes `share` in the `<img>`/`<audio>` URL; the cookie proves who).
- `200` bytes with the stored `Content-Type`, `Cache-Control: private, no-store`, `Vary: Authorization, Cookie`, Range supported (206/416).
- `401` no credentials (or no `share` and no credentials) · `403` not a member, or another trip's share · `404` gone.
- Not chat (adverts, email pictures, profile photos) and every chat file stored before this branch: public by id as before, `public, max-age=31536000, immutable`.
- `/api/` is never stored by the edge page cache (lib/edge-page-cache.ts `path` rule; tested).

## 3. Push (FCM HTTP v1)

### `POST /api/push/register` (Bearer)

Body exactly as push-server-needs.md §1. Upsert by (traveler, token). `200 {"ok":true}` · `400 bad-request` unreadable · `401` missing/expired/revoked token · `429` over 30 per hour.
Stored: token, platform, locale (`en`/`he`), IANA timeZone (invalid → UTC), appVersion, versionCode (a number or numeric string; missing or anything else is stored as null), settings (types default on, `daily` default off), the share the traveler signed in through, updatedAt.

### `POST /api/push/unregister` (Bearer) `{token}`

`200 {"ok":true}` even when it was already gone; `401` only for a missing/dead Bearer.

### Sends (data-only; no `notification` block)

`android: {priority: "HIGH", ttl: "86400s", collapse_key: "chat-<shareId>" | "update-<shareId>"}`; `data` = `{type, trip, route, title (≤120), text (≤300), rowId}`, all strings.

- **chat**: on every new trip-group message (not duplicates), to all members' tokens except the sender's (and any token the sender also registered on that phone). `text` = the message, or "Photo" / "Voice note" ("תמונה" / "הודעה קולית" for `he`).
- **update**: when the organizer's saved itinerary change produces a "Trip updated" alert (website save, or publishing to travelers), `route: "itinerary"`, title = trip name, text = the change summary. One per trip per 5 minutes; changes inside the window are not queued.
- Filters per token: `settings.enabled`, `settings.types[type]`. Call pushes: `types.call=false` is treated as on when `versionCode` is missing, invalid or below 111 (apps before vc111, including vc110, which reports appVersion "2.0.5", sent `call=false` without the traveler choosing it), both when registering and for stored registrations without a versionCode. From `versionCode` 111 on, the traveler's call choice is kept whatever `appVersion` says. `settings.enabled=false` still blocks every push. Quiet hours are no longer applied on the server; a stored or sent `settings.quietHours` is ignored.
- `404 UNREGISTERED` / `400 INVALID_ARGUMENT` naming the token → token deleted for **all** travelers. Tokens not refreshed in 60 days are deleted when next considered. Tokens are deleted when a traveler's sign-ins are revoked (organizer revoke, sign out everywhere) and on data deletion.
- OAuth: an RS256 JWT signed with WebCrypto from the `FCM_SERVICE_ACCOUNT_JSON` secret, exchanged at Google's token endpoint; the access token is cached in the isolate until a minute before expiry. No SDK.

## 4. `POST /api/account/delete-data` (Play data safety, need 7)

Two steps; nothing is deleted on step 1.

1. `{"step":"preview", "scope"?: "chat"|"everything", "code"?: "<shareId>"}` → `200 {willDelete: {chatMessages, photosAndVoiceNotes, trips, pushTokens, tripSignIns, supportMessages, account}, scope, confirmToken, expiresAt, confirmWith}`.
2. `{"step":"confirm", "confirm":"DELETE", "confirmToken":"…", same scope/code}` → `200 {ok: true, deleted: {…counts, account}}`. The token lasts 10 minutes and only for the same person, trip and scope.

Auth: Bearer (one traveler on one trip; default scope `chat`) or the account cookie (same-origin; default scope `everything`). With the cookie, chat data covers every trip the account planned or was invited to by email; `code` adds a trip joined with a personal code. `willDelete` also has `trips` (how many trip chats are covered). There is no unauthenticated delete.

Deletes: that person's messages in every channel of those trips, the photos and voice notes in them (R2 objects), their push tokens, every sign-in of theirs on those trips, and the support messages (§6) they sent from that sign-in or the account, with their photos; with `everything`, also the website sign-in account and everything stored on it (a Bearer from an email sign-in reaches that account; a personal-code sign-in has none). Not deleted: other people's messages, and the organizer's itinerary (the organizer removes a traveler from it).

Errors: `400 bad_step | confirm_required | confirm_expired | no_trip`, `401`, `403` (cookie, cross-site), `429 rate_limited` (10/hour), `503 partial`.

## 5. `/delete-account` (Google Play's data-deletion URL)

Public page: `https://whitegloveitineraries.com/delete-account` once on production (preview: `/delete-account` on the preview host). It gives the in-app steps (Settings → Privacy → **Clear my data** for what's on the phone), lists what gets deleted, and then:

- signed in on the website (cookie): a two-step delete — "Review what will be deleted" (`step: "preview"`, `scope: "everything"`) shows the counts, the person types `DELETE`, then "Delete permanently" (`step: "confirm"`). Errors are shown; nothing is deleted on failure.
- anyone else: "Sign in" (`/login?next=/delete-account`) or "Email a deletion request" — `mailto:contact@whitegloveitineraries.com` with the subject "Delete my White Glove Itineraries account and data" prefilled. There is no web form, so nothing sends mail and Turnstile isn't needed.

The privacy page's `#account-deletion` section links to it.

### Privacy page text (preview branch: the Notifications sentence is in the app notice, and #account-deletion links to /delete-account; the rest is a suggestion)

> **Deleting your data.** You can delete your trip chat messages, the photos and voice notes you sent, your notification settings and your sign-ins on a trip, yourself or by writing to us. Deleting your account removes your account and everything stored on it. We confirm before anything is deleted. Messages other people wrote and the organizer's itinerary are not deleted.
>
> **Notifications.** If you turn on notifications, we store your phone's push token (a device identifier from Google Firebase Cloud Messaging) together with your notification choices, only to deliver new chat messages and trip updates. We delete it when you turn notifications off, sign out, or delete your data. Google processes the delivery.
>
> **Photos and voice notes** you send in a trip chat are stored privately and shown only to the people on that trip.

## 6. `POST /api/support` — Contact support (spec: docs/support-api-needs.md)

For App Builder. The app's Settings → Contact support and the website's `/contact/support` form both post here.

**Request:** `POST /api/support`, `Content-Type: application/json`, optional `Authorization: Bearer <accessToken>`, optional `X-WGI-Client: native/2.0.3`. Body up to 3 MB:

```json
{
  "type": "broken" | "idea" | "opinion" | "other",
  "message": "1–2,000 characters after trimming",
  "photo": "data:image/jpeg;base64,…" | null,
  "diagnostics": { "appVersion": "2.0.3", "versionCode": 203 | null, "deviceModel": "Pixel 8", "osVersion": "Android 15" } | null,
  "clientMessageId": "<uuid>",
  "locale": "en" | "he"
}
```

- `photo`: JPEG only, at most 2 MB decoded (2,097,152 bytes). It is stored privately in R2 as the raw bytes; `GET /api/media` never serves it (only the admin screen does).
- `diagnostics`: exactly those four fields, or `null`. Strings are trimmed to 120 characters; `versionCode` is an integer or `null`.
- `locale` may be left out (it defaults to `en`).
- Bearer is optional. A valid one attaches the trip sign-in (and its account for an email sign-in). An expired, revoked or forged token is **ignored**, and the message is accepted signed out. The route never answers 401 or 403 for a bad token, so the app's "resend without a token on 401/403" fallback is harmless but never needed. On the website, the account cookie is attached (same-origin only).

**Responses (always JSON, `Cache-Control: private, no-store`):**

| Status | Body | When |
|---|---|---|
| `201` | `{"ok": true, "id": "<uuid>"}` | Stored. A repeat of an already-stored `clientMessageId` returns the same `201` with the **same id** (checked before the rate limit, so a retry is never 429). |
| `400` | `{"error": "bad_request" \| "bad_type" \| "bad_message" \| "bad_photo" \| "bad_diagnostics" \| "bad_client_message_id" \| "bad_locale", "message": "…"}` | Invalid JSON or field. `message` can be shown to the person. |
| `403` | `{"error": "cross_site", "message"}` | A browser `Origin` from another site (the app sends no Origin). |
| `413` | `{"error": "too_large", "message"}` | Photo over 2 MB decoded, or body over 3 MB. |
| `429` | `{"error": "rate_limited", "message"}` + `Retry-After: <seconds>` | 10 per hour per IP address; 20 per day per account or trip sign-in. |
| `503` | `{"error": "unavailable", "message"}` | Storage down; nothing was saved, so retry with the same `clientMessageId`. |
| `405` | `{"error": "method_not_allowed"}` | GET or anything else. |

**What happens:** the message is stored first. After the response, the Worker emails contact@whitegloveitineraries.com through the existing Resend setup (`after()`, kept alive by `waitUntil`), with the photo attached, the account or traveler name, and the diagnostics. The subject is `Support (<type>): <first 60 characters>`. If the email fails, the response is still `201`; the failure is recorded in `white-glove:email-log`, and the message is still on the admin **Messages** screen under "Contact support".

**Retention (proposed):** each message and its photo are deleted automatically after **180 days**. They are also deleted by `POST /api/account/delete-data` (§4: `willDelete.supportMessages` / `deleted.supportMessages`) for the trip sign-in or account that sent them. A message sent signed out can't be tied to anyone, so it is deleted only at 180 days, or by request to contact@. No IP address is stored; the rate limiter keeps short-lived counters only.

**Live flag:** tell App Builder `SUPPORT_LIVE` once this is on production. Until then it is on the preview only.

