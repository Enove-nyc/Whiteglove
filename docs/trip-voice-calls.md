# Private trip voice calls: server contract

The API remains off by default. Only enable on separate test configuration first, with an isolated store and dedicated LiveKit Cloud Build project. Set the server-only `WGI_TRIP_CALLS=1`, `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET` in the Worker. Confirm the project is on the free Build plan with hard cap, no card and no paid upgrades; the API cannot infer billing status from an SDK credential. Never put credentials in a browser bundle, app, repository, log, or screenshot.

## POST /api/trip-group/calls

Send JSON `{code, action, callId?}`. The code is the same private trip lookup used by trip chat; ownership or private invitation/personal-code sign-in is still checked on each request. Website uses its existing session and same origin; Android uses its existing trip Bearer credential.

- `status` returns `{ok:true,call:null}` or `{ok:true,call:{id,state,incoming,expiresAt}}`.
- `start` starts a single 45-second invitation for the trip. Duplicate start from the same member reuses the original call.
- `join` includes `callId`; issues only the requesting member's short-lived `connection:{url,token,expiresAt}`. First answer wins the second seat. The calling device can join while ringing. A successful rejoin by either participant can request a fresh token.
- `decline` includes `callId`; dismisses the invitation for this traveler only and returns their `declined` state.
- `end` includes `callId`; only the caller or answering member can end the call. The app should disconnect immediately. The server also closes the room in the background and attempts to revoke current tokens.
- Call conflicts are HTTP 409, unauthorized and wrong trip use existing private trip auth errors, and unconfigured or temporarily unavailable service is HTTP 503 `calls_unavailable`. The client should show its localized unavailable message on LiveKit room connection/cap errors too.
- Connection tokens stay in memory and are never logged, stored, sent as push payloads, or forwarded over chat. The expiry applies to admission; already-connected media must be disconnected by the clients and end flow. Clients should observe the current call expiry and clean up their foreground audio service.

## Push hook

Enable `WGI_CALL_PUSH=1` only after a compatible client is ready. Device registration must explicitly include `settings.types.call:true`. Existing disabled notifications and quiet hours are honored. The payload contains `type:"call"`, `trip`, `shareId`, `route:"chat"`, `rowId:""`, `title`, `text`, `callId`, and `expiresAt`. The trip identifier is the individual device's existing share context, never the initiator's code. An old client never opts into call push. Re-check status with the user's existing credentials after opening the notification; a late/stale invitation is harmless and should not ring.

## Release checks still required

Use synthetic trip members across two test phones, and phone to browser, in English, Spanish, and Hebrew. Verify a non-member cannot obtain tokens, reject a third join, correct localized push after explicit opt-in, quiet hours, revocation/room closure, audio permission denial, cancellation/missed ring, and unavailable UX after provider limit. No production credentials, call, or push were used for the automated tests.
