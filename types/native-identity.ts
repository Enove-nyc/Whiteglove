/**
 * Shared shapes for traveler identity — the native app (Android shell 1.1.0+)
 * and the web use the same participant model. Routes:
 *   POST /api/native/v1/identity/redeem   NativeRedeemRequest  -> NativeTokenResponse
 *   POST /api/native/v1/identity/login    NativeLoginRequest   -> NativeTokenResponse
 *   POST /api/native/v1/identity/refresh  NativeRefreshRequest -> NativeTokenResponse
 *   GET  /api/native/v1/identity/me       (Bearer)             -> NativeMeResponse
 *   POST /api/native/v1/identity/revoke   (Bearer) NativeRevokeRequest -> NativeRevokeResponse
 *   GET  /api/native/v1/profile           (Bearer)             -> NativeProfile
 *   PUT  /api/native/v1/profile           (Bearer) NativeProfile -> NativeProfile
 * Every error body is NativeIdentityError.
 */

export type ParticipantRole = "organizer" | "co-organizer" | "traveler";

export type NativeParticipant = {
  /** Server-assigned, stable across devices, codes and sign-ins. Chat authorship uses it. */
  id: string;
  /** The one display name — the traveler record's name. */
  name: string;
  role: ParticipantRole;
  /** The itinerary traveler this participant is; null for the organizer. */
  travelerId: string | null;
  trip: {
    /** The share code the credential was presented with. */
    shareId: string;
    /** This traveler's own door (/t/{travelerShareId}/app); null for the organizer. */
    travelerShareId: string | null;
    title: string;
    startDate: string;
    endDate: string;
  };
};

export type NativeTokenResponse = {
  tokenType: "Bearer";
  accessToken: string;
  /** Seconds until accessToken expires. */
  expiresIn: number;
  refreshToken: string;
  /** Seconds until refreshToken expires if never used. */
  refreshExpiresIn: number;
  /** "code" (personal code) or "email" (password sign-in). */
  via: "code" | "email";
  participant: NativeParticipant;
  /** All trips this account can open. Present when sign-in found more than one. */
  trips?: { shareId: string; title: string }[];
  /** Present and true only for Pro accounts (omitted for non-Pro users). */
  pro?: boolean;
};

/** shareId may be omitted (app 2.0.6): the trip is found from the personal code. */
export type NativeRedeemRequest = { shareId?: string; personalCode: string };
/** shareId may be omitted when the account belongs to exactly one trip. */
export type NativeLoginRequest = { email: string; password: string; shareId?: string; /** The 6-digit authenticator code, when the account has two-step sign-in. */ code?: string };
export type NativeRefreshRequest = { refreshToken: string };
/** allDevices: also end this traveler's other sign-ins on THIS trip (never other trips or travelers). */
export type NativeRevokeRequest = { allDevices?: boolean };
export type NativeRevokeResponse = { revoked: number };
export type NativeMeResponse = { participant: NativeParticipant; via: "code" | "email"; accessExpiresAt: string; pro?: boolean };

/**
 * Account traveler profile for the companion app. Same store as
 * /api/account/traveler-profile. Email sign-in required (a personal-code
 * token has no account). homeAirport is "" or a 3-letter IATA code.
 * traveler ids must belong to the signed-in account.
 */
export type NativeProfileSeat = "no-preference" | "window" | "aisle";
export type NativeProfileMeal = "no-preference" | "kosher" | "vegetarian" | "vegan" | "halal" | "gluten-free" | "child";
export type NativeProfile = {
  homeCity: string;
  homeAirport: string;
  travelers: { id: string; seat: NativeProfileSeat; meal: NativeProfileMeal }[];
};

export type NativeIdentityErrorCode =
  | "disabled"              // 404: the identity feature flag is off
  | "bad-request"           // 400
  | "invalid-credentials"   // 401: login — wrong email/password (always the same answer)
  | "two-factor-required"   // 401: login — password matched, the account has two-step sign-in and no code was sent
  | "two-factor-invalid"    // 401: login — the two-step code did not match
  | "code-not-recognized"   // 404: redeem — no such code on that trip (same answer for every miss)
  | "code-replaced"         // 410: redeem — the organizer replaced or removed this code
  | "unauthorized"          // 401: missing/invalid bearer or refresh token
  | "token-expired"         // 401: access token expired — call refresh
  | "token-reused"          // 401: an already-used refresh token; that token family is now revoked
  | "refresh-in-progress"   // 409: the same refresh token was just rotated (concurrent refresh) — use the newer one
  | "revoked"               // 410: this sign-in was revoked, the code was replaced, or the traveler was removed
  | "forbidden"             // 403: valid credential, but for another trip
  | "not-on-trip"           // 403: login — account is not a traveler or organizer on that trip
  | "choose-trip"           // 409: login without shareId and the account has several trips (see `trips`)
  | "rate-limited"          // 429: see retryAfter (seconds)
  | "invalid-reset"         // 400: reset-password — invalid/expired code or weak password
  | "account-required"      // 403: accept-invitation — requires an email-backed account token
  | "identity-mismatch"     // 403: accept-invitation — token email does not match invitation
  | "invitation-inactive"   // 403: accept-invitation — trip invitation revoked or traveler removed
  | "invitation-invalid"    // 403: accept-invitation — unknown, revoked, or expired invitation
  | "invitation-used"       // 409: accept-invitation — invitation already accepted
  | "unavailable";          // 503

export type NativeIdentityError = {
  error: NativeIdentityErrorCode;
  message: string;
  retryAfter?: number;
  trips?: { shareId: string; title: string }[];
};

/** What getNativeTraveler(request, shareId) hands a trip/chat/file/wallet route. */
export type NativeTraveler = {
  participantId: string;
  name: string;
  role: ParticipantRole;
  ownerEmail: string;
  tripId: string;
  travelerId: string | null;
  travelerShareId: string | null;
  /** The signed-in account behind an email sign-in; null for a personal code. */
  accountEmail: string | null;
  via: "code" | "email";
  familyId: string;
  /** Chat group key (same as the family chat's). */
  group: string;
  /** True only when the signed-in account is in WGI_CONFIG.PRO_ACCOUNTS. */
  pro?: boolean;
};

export type NativeTravelerResult =
  | { ok: true; traveler: NativeTraveler }
  | { ok: false; status: 401 | 403 | 410 | 503; error: NativeIdentityErrorCode; message: string };
