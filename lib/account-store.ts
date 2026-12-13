import { deriveAccountPassword } from "@/lib/account-password";
import { DateTime } from "luxon";
import { createInvitedAccount } from "@/lib/account-invitations";
import { createHash, createHmac, createCipheriv, createDecipheriv, randomBytes, randomInt, timingSafeEqual } from "crypto";
import { type AccountPlan, planOf } from "@/lib/account-plans";
import { sharedTripPictures, travelerAttachments, withoutAttachments } from "@/lib/attachments";
import { buildDays, emptyItinerary, flightRouteLabel, redactForTraveler, travelersOf, participantsOf, travelerUnitKey, type Itinerary } from "@/data/itinerary";
import { proposalOptionToItinerary, type Proposal } from "@/data/proposal";
import type { ManualTripStage } from "@/data/trip-pipeline";
import { formatCents, type PaymentRecord, type TripBalance } from "@/data/trip-payments";
import type { CommissionRecord } from "@/data/trip-commission";
import type { AddonItem } from "@/data/trip-addons";
import { recentActivity, withActivity, type ActivityEntry } from "@/data/trip-activity";
import { tripSignature, type PackingList } from "@/data/packing-list";
import { suggestPackingList } from "@/lib/packing-ai";
import { dismissSuggestion, itinerarySignature, type OptimizationResult } from "@/data/itinerary-optimization";
import { suggestItineraryOptimizations } from "@/lib/itinerary-optimization-ai";
import { emptyTranslation, type TranslatedItinerary } from "@/data/itinerary-translation";
import { translateFields, type TranslationField } from "@/lib/itinerary-translation-ai";
import type { AdvisorWelcome } from "@/data/advisor-welcome";
import { alertsFromStatusChange, flightRecheckMs, type FlightStatusSnapshot, type TripAlert } from "@/data/trip-alerts";
import { summarizeItineraryChange, type ItineraryChange } from "@/data/trip-changes";
import { accepting, openStatus, withOpen, withRevoked, type OpenStatus, type ShareOpens } from "@/lib/share-opens";
import { tripTimeZone } from "@/lib/trip-timezone";
import { checkFlightStatus } from "@/lib/flight-status";
import type { LibraryItem, LibraryPack } from "@/data/library";
import { detailsProgress, TRAVELER_DETAILS_FIELDS, missingRequiredFields, type ClientFormResponse, type ClientFormTemplate } from "@/data/client-form";
import { limitsFor } from "@/lib/account-limits";
import { getLimitOverrides } from "@/lib/account-limits-store";
import { getPlan } from "@/lib/account-plan-store";
import { inviteProblem, readTeam, type TeamMember } from "@/data/team";
import { clientsFromTrips, emptyClientProfile, tripsForClient, type ClientProfile, type ClientSummary } from "@/data/clients";
import { identityKey, normalizeIdentity } from "@/lib/identity";
import { type Collaborator, type TripRole, may, readCollaborators, roleOf } from "@/lib/trip-roles";
import { passwordProblem } from "@/lib/password-rules";
import type { SavedPlace } from "@/data/route-utils";
import { accountCookieName, createAccountSession, parseAccountSession } from "@/lib/account-session";
import { templateFromTrip, tripFromTemplate } from "@/lib/trip-templates";
import { readTemplatesStore, writeTemplatesStore, type SavedTemplate } from "@/lib/trip-templates-store";
import type { PushSubscriptionRecord } from "@/data/push-subscriptions";
import { sendPushToSubscriptions, type PushPayload } from "@/lib/push-notify";

type RedisResult<T> = { result?: T };

export type AccountRecord = {
  /**
   * What the account is called and stored under: an email address, or a phone
   * number in E.164.
   *
   * The field keeps the name `email` because everything in the site and every
   * record already written uses it, and renaming it would break accounts that
   * exist. Read it as "the thing they sign in with"; `identityKind` says which
   * it is, and `describeIdentity` spells it for a person.
   */
  email: string;
  /** "email" or "phone". Absent on accounts made before phones were allowed. */
  identityKind?: "email" | "phone";
  name?: string;
  /** A contact number, whether or not it is what they sign in with. */
  phone?: string;
  passwordHash: string;
  salt: string;
  createdAt: string;
  /**
   * Traveler, Gold or Business. Absent on every account made before plans
   * existed, which reads as Traveler — exactly what it was before.
   *
   * Set only from the admin (app/admin/accounts/actions.ts). Nothing reads it
   * to allow or refuse anything; see lib/account-plans.ts for why.
   */
  plan?: AccountPlan;
  planSince?: string;
  planSetBy?: string;
  verifiedAt?: string;
  verificationCodeHash?: string;
  verificationCodeExpiresAt?: string;
  verificationRequestedAt?: string;
  resetCodeHash?: string;
  resetCodeExpiresAt?: string;
  /**
   * When this account was first signed into with Google.
   *
   * The SAME account either way — signing in with Google is this person
   * skipping the password, not a second identity. Kept so the account screen
   * can say how they get in, and so support can answer "why is there no
   * password on this one".
   */
  googleLinkedAt?: string;
  /**
   * True when the account was opened by signing in with Google and no password
   * has ever been chosen for it.
   *
   * `passwordHash` and `salt` are still filled, with random bytes that are the
   * hash of nothing — so every existing check keeps working and no password
   * anybody can type will ever match. "Forgotten password" sets a real one.
   */
  noPasswordYet?: boolean;
  /**
   * The unguessable media-store id of their profile picture (lib/media.ts),
   * absent when they have not chosen one. It appears beside reviews they
   * publish and nowhere else — the account page says so next to the control,
   * and nothing else on the site reads it.
   */
  avatarMediaId?: string;
  /**
   * A Business account's own roster of staff logins — see data/team.ts. Only
   * ever set on the OWNER's own record; a team member's record never carries
   * a copy of this, only teamOwnerEmail pointing the other way. Read and
   * written together with teamOwnerEmail below by inviteTeamMember,
   * acceptTeamInvite and removeTeamMember, never by hand elsewhere.
   */
  team?: TeamMember[];
  /**
   * Set on a STAFF MEMBER's own account once they accept an invite — the
   * normalized email of the Business account whose trips, pipeline, library
   * and clients they now work against instead of their own (empty) ones. See
   * resolveBusinessOwner, the one seam that reads this to decide whose data
   * a signed-in login actually operates on.
   *
   * NEVER SET ON THE OWNER'S OWN RECORD. An account cannot be a member of
   * itself, and a record carrying both `team` and `teamOwnerEmail` would be
   * a business owned by another business — removeTeamMember and
   * acceptTeamInvite both guard against this.
   */
  teamOwnerEmail?: string;
};

/**
 * One trip in the account: an itinerary, the route of places behind it, and
 * whoever it has been shared with.
 *
 * A person planning Poland in the spring and Ukraine in the autumn was, until
 * now, planning over the top of themselves — there was one itinerary per
 * account and saving the second lost the first.
 */
export type SavedTrip = {
  id: string;
  name: string;
  /**
   * Who this trip is being planned FOR, when that is somebody else.
   *
   * A Business account plans for other people, and twenty of their trips are
   * called "Italy", "Italy" and "Italy 2" — which is fine for somebody with two
   * trips and useless for somebody with twenty. This is the field that tells
   * them apart, and it is the name that goes on the cover of the document their
   * client is handed.
   *
   * Empty for everybody else, and empty is the normal case. A traveller
   * planning their own trip is not a client of anybody.
   */
  client?: string;
  /**
   * The advisor a Business account has put on this trip — the person in their
   * office the client is dealing with.
   *
   * Shown to the client as their point of contact in the app; it is the name
   * the trip carries, not the account's. Empty for everybody else, and empty is
   * the normal case — a traveller planning their own trip has no advisor.
   */
  advisor?: string;
  itinerary: Itinerary;
  route: SavedPlace[];
  /**
   * Which readiness alerts have already been sent to the owner's own phone,
   * by lib/trip-alerts.ts's `key`, with the day each went.
   *
   * The alerts themselves are computed fresh every time and stored nowhere —
   * right for a page, useless for a daily job, which would otherwise send the
   * same Shabbos clash every morning until somebody either fixed it or turned
   * notifications off. This is the only thing that makes it once.
   */
  alertsPushed?: Record<string, string>;
  /**
   * Tokens this trip has had and stopped. Kept so the open history of a
   * stopped link survives it; the token itself opens nothing once its share
   * record is deleted.
   */
  revokedShareIds?: string[];
  /** Public read-only token, when this particular trip is shared. */
  shareId?: string;
  /**
   * Who it is shared with and what each may do.
   *
   * Stored as `Collaborator[]`. Trips saved before roles existed hold plain
   * strings; readCollaborators takes both and calls every old one a VIEWER,
   * which is what they could already do. See lib/trip-roles.ts.
   */
  collaborators?: (string | Collaborator)[];
  /**
   * What the planner is offering before the trip is confirmed — one or more
   * options the client compares and picks between. Absent until the planner
   * starts one; stays after it is converted, as the record of what was
   * actually offered and approved.
   */
  proposal?: Proposal;
  /** Public read-only token for the proposal above — separate from `shareId`
   *  (the itinerary's own link), since a client may hold one before the
   *  other exists. */
  proposalShareId?: string;
  /**
   * One traveler's own door into the trip app, keyed by their id in
   * itinerary.travelers — for a family or group trip where each person gets
   * their own link rather than everyone sharing the one trip-wide link.
   * Most trips never use this; it stays empty.
   */
  travelerShares?: Record<string, string>;
  /** Original wallet identifiers kept when a traveler’s access code changes. */
  travelerWalletKeys?: Record<string, string>;
  travelerPublication?: { itinerary: Itinerary; updatedAt: string; alerts?: TripAlert[]; departureReminderDate?: string };
  /**
   * The pre-trip form a client fills out — legal name, passport, emergency
   * contact, preferences, whatever the planner asks for. The template (which
   * fields, which are required) is not sensitive; the answers are, so they
   * are read back only through the planner's own authenticated route, never
   * through a shared itinerary, a proposal, or the app. See data/client-form.ts.
   */
  formTemplate?: ClientFormTemplate;
  formShareId?: string;
  formResponses?: ClientFormResponse[];
  /**
   * Set only before a proposal exists — an inquiry the planner hasn't started
   * active work on yet, versus one they have. Every later stage is read off
   * the proposal's own status and the trip's own dates instead; see
   * data/trip-pipeline.ts for why nothing past this is stored by hand.
   */
  pipelineStage?: ManualTripStage;
  /**
   * Whether this trip sends its client automatic reminders — see
   * lib/trip-reminders.ts for what and when. OFF by default on every trip:
   * nothing is ever sent to a client the advisor did not choose this for.
   */
  autoReminders?: boolean;
  /**
   * When each automatic reminder last went out, ISO date — so a reminder
   * fires once, ever, per trip rather than every day a window holds true.
   * See lib/trip-reminders.ts.
   */
  remindersSent?: { departure?: string; balanceDue?: string };
  /**
   * This trip's payment balance — total, split across families/travelers,
   * any deposit/installment schedule, and the ledger of what has actually
   * been paid. Absent until the planner sets one up. See data/trip-payments.ts.
   */
  balance?: TripBalance;
  /**
   * What the agency earns from this trip's suppliers — a different money
   * from `balance` above (a client's payments). Absent until the planner
   * logs a booking. See data/trip-commission.ts.
   */
  commissions?: CommissionRecord[];
  /**
   * Optional extras offered on top of this trip — travel insurance, an
   * airport transfer, a private tour — each accepted or declined by the
   * client through its own public link. Absent until the planner offers
   * one. See data/trip-addons.ts.
   */
  addons?: AddonItem[];
  /** Public read-only token for the add-ons list above — separate from
   *  `shareId` and `proposalShareId`, the same reason those two are kept
   *  apart from each other. */
  addonsShareId?: string;
  /**
   * What actually happened on this trip, in order — a proposal sent or
   * answered, a payment landing, an add-on accepted, a stage changed by
   * hand. Absent until the first entry. See data/trip-activity.ts.
   */
  activity?: ActivityEntry[];
  /**
   * AI-suggested packing list for this trip. Absent until first generated;
   * regenerated on request when the trip has changed since. See
   * data/packing-list.ts and lib/packing-ai.ts.
   */
  packingList?: PackingList;
  /**
   * AI suggestions for the itinerary's own pacing and flow. Absent until
   * first generated. See data/itinerary-optimization.ts and
   * lib/itinerary-optimization-ai.ts.
   */
  optimization?: OptimizationResult;
  /**
   * When a post-trip rating request was sent to the client, if ever. Set by
   * markRatingRequestSent — the one thing that stops the pipeline flagging a
   * completed trip for a rating request every time it's viewed after the
   * first send. See data/trip-reminders.ts.
   */
  ratingRequestSentAt?: string;
  /**
   * Translated read-outs of this itinerary's free text, one per language
   * asked for so far — keyed by the language name exactly as typed. Absent
   * until first generated. See data/itinerary-translation.ts.
   */
  translations?: Record<string, TranslatedItinerary>;
  /**
   * A short welcome video from the advisor, shown to the client on the
   * proposal before they've even said yes. Absent until uploaded. See
   * data/advisor-welcome.ts.
   */
  advisorWelcome?: AdvisorWelcome;
  /**
   * What the advisor recorded earning on this trip — typed in by hand, not
   * worked out from a percentage or read off a booking. Bookings on this
   * site can come from more than one supplier with different commission
   * terms, so a formula here would be a guess dressed up as a fact; a
   * number the advisor typed in themselves is at least honestly theirs.
   * Absent until they enter one. Whole cents, the same convention as
   * TripBalance — see formatCents in data/trip-payments.ts.
   *
   * THE QUICK NUMBER, ALONGSIDE THE FULL LEDGER. `commissions` above is the
   * per-supplier breakdown (data/trip-commission.ts); this is the one figure
   * an advisor types straight onto the trip without itemising. Neither is
   * derived from the other — an advisor may use either, or both.
   */
  commissionCents?: number;
  commissionCurrency?: string;
  /**
   * The last real reading of each of this trip's flights — keyed by the
   * flight's own id. Absent until a flight is actually checked. See
   * lib/flight-status.ts and checkTripFlightStatus below.
   */
  flightStatus?: Record<string, FlightStatusSnapshot>;
  /**
   * What a flight-status check found worth telling somebody about — a
   * meaningful delay, a cancellation, a real gate/terminal change. Not every
   * status reading becomes one of these; see data/trip-alerts.ts.
   */
  alerts?: TripAlert[];
  /**
   * Devices asking to be pushed a notification when one of the alerts above
   * is created — a client's own phone, subscribed from inside the app they
   * were sent (see components/companion/CompanionApp.tsx). Absent until
   * somebody actually opts in; never set on their behalf.
   */
  pushSubscriptions?: PushSubscriptionRecord[];
  createdAt: string;
  updatedAt: string;
};

export type AccountData = {
  /**
   * The open trip's route and itinerary, kept as they always were.
   *
   * Everything else in the site reads these two fields — the print view, the
   * share links, the admin account list. Rather than rewrite all of it, the
   * trips layer keeps them pointing at whichever trip is open, so an account
   * that has never made a second trip behaves exactly as before.
   */
  route: SavedPlace[];
  favorites: SavedPlace[];
  itinerary?: Itinerary;
  itineraryShareId?: string;
  /** Strings on trips saved before roles. Read with readCollaborators. */
  itineraryCollaborators?: (string | Collaborator)[];
  /** Every trip in the account. Absent on accounts made before this existed. */
  trips?: SavedTrip[];
  activeTripId?: string;
  /**
   * The planner's own reusable content — hotels, activities, tours,
   * contacts — and the destination packs built from them. Belongs to the
   * ACCOUNT, not one trip, since the whole point is using the same saved
   * hotel on a dozen different trips instead of retyping it each time.
   */
  library?: { items: LibraryItem[]; packs: LibraryPack[] };
  /**
   * A note or preference that belongs to the CLIENT, not any one trip —
   * "aisle seat, no shellfish" is true across every trip they take. Keyed by
   * data/clients.ts's clientKey() of the name typed onto SavedTrip.client;
   * the roster of clients itself is never stored — it's derived fresh from
   * the trips every time, the same way library packs resolve their items
   * fresh rather than keeping a copy.
   */
  clients?: Record<string, ClientProfile>;
  /**
   * The advisor's own saved trip shapes, from before templates got their own
   * store (lib/trip-templates-store.ts) — read once, by getTemplates below,
   * to carry an account's existing templates into the new store. Nothing
   * writes here any more.
   */
  templates?: SavedTemplate[];
  /**
   * The traveller's OWN devices, for the alerts about their own trip.
   *
   * Kept on the account rather than on a trip, which is the opposite of
   * SavedTrip.pushSubscriptions and deliberately so. A client has no account
   * at all — only the per-trip link they were sent — so their phone can only
   * belong to that one trip. The person who owns the account is the other way
   * round: they have several trips and one phone, and a device they turned on
   * once should not have to be turned on again for next year's trip.
   */
  pushSubscriptions?: PushSubscriptionRecord[];
  updatedAt?: string;
};

// One entry in a person's "shared with me" index.
export type SharedTrip = {
  ownerEmail: string;
  ownerName?: string;
  title: string;
  shareId: string;
  /** What this person may do on it. Absent on entries written before roles. */
  role?: TripRole;
};

export type AccountSummary = {
  email: string;
  name?: string;
  phone?: string;
  routeCount: number;
  favoriteCount: number;
  createdAt?: string;
  verifiedAt?: string;
  /** Their profile picture's media id, for the account screen to show it. */
  avatarMediaId?: string;
};

function redisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

async function redis<T>(command: string | (string | number)[]) {
  const config = redisConfig();
  if (!config) return undefined;
  try {
    const restCommand = typeof command === "string";
    const response = await fetch(restCommand ? `${config.url}/${command}` : config.url, {
      ...(restCommand ? {} : { method: "POST", body: JSON.stringify(command) }),
      headers: { Authorization: `Bearer ${config.token}`, ...(restCommand ? {} : { "Content-Type": "application/json" }) },
      cache: "no-store",
    });
    if (!response.ok) return undefined;
    return (await response.json()) as RedisResult<T>;
  } catch {
    return undefined;
  }
}

function accountKey(email: string) {
  return `white-glove:account:${email}`;
}

function dataKey(email: string) {
  return `white-glove:account-data:${email}`;
}

/**
 * The one spelling an account is stored under.
 *
 * An account is named by an email address or by a phone number, and both are
 * just strings — so both work as the key, provided each has exactly one
 * spelling. "(555) 123-4567" and "+1 555 123 4567" have to land on the same
 * account, or somebody signs up twice without meaning to.
 *
 * Anything unreadable falls back to trimmed lower case rather than being
 * rejected here, so an account made before this existed still looks itself up.
 */
function normalizeId(identifier: string) {
  return identityKey(identifier);
}

async function passwordMatches(password: string, record: AccountRecord) {
  if (!/^[a-f0-9]{128}$/.test(record.passwordHash)) return false;
  const actual = await deriveAccountPassword(password, record.salt);
  return timingSafeEqual(Buffer.from(actual, "hex"), Buffer.from(record.passwordHash, "hex"));
}

function verificationSecret() {
  const configured = process.env.WHITE_GLOVE_SESSION_SECRET?.trim() || process.env.ADMIN_PASSWORD?.trim();
  if (configured) return configured;
  // Fail closed in production: a code HMAC'd with a constant compiled into the
  // source could be forged offline. The dev constant survives only locally.
  if (process.env.NODE_ENV !== "production") return "white-glove-development-secret";
  throw new Error("WHITE_GLOVE_SESSION_SECRET (or ADMIN_PASSWORD) must be set in production.");
}

function verificationCode() {
  // A security code, so it comes from the CSPRNG, not Math.random — the latter
  // is predictable and its stream is recoverable from a few observed outputs,
  // which would let an attacker anticipate the next sign-up or reset code.
  return String(randomInt(100000, 1000000));
}

function hashVerificationCode(email: string, code: string) {
  return createHmac("sha256", verificationSecret()).update(`${normalizeId(email)}:${code}`).digest("base64url");
}

export function hasAccountStorage() {
  return Boolean(redisConfig());
}

export function createSessionCookie(email: string) {
  return createAccountSession(email);
}

export function readSessionEmail(cookieValue?: string) {
  return parseAccountSession(cookieValue);
}

async function readJson<T>(key: string) {
  const response = await redis<string>(`get/${encodeURIComponent(key)}`);
  if (!response?.result) return undefined;
  try {
    return JSON.parse(response.result) as T;
  } catch {
    return undefined;
  }
}

async function writeJson(key: string, value: unknown) {
  const response = await redis<string>(["SET", key, JSON.stringify(value)]);
  return response?.result === "OK";
}

export async function getAccountRecord(email: string) {
  const normalized = normalizeId(email);
  return readJson<AccountRecord>(accountKey(normalized));
}

export type AdminAccountSummary = {
  email: string;
  name?: string;
  phone?: string;
  createdAt?: string;
  verifiedAt?: string;
  routeCount: number;
  favoriteCount: number;
  itineraryCount: number;
  /** Traveler, Gold or Business. See lib/account-plans.ts — nothing is behind one yet. */
  plan: AccountPlan;
};

const ACCOUNT_PREFIX = "white-glove:account:";

/**
 * Every registered account, for the owner's admin view. Scans the Redis
 * keyspace (SCAN) rather than needing an index, so it includes accounts made
 * before this feature. Returns only owner-appropriate fields — never the
 * password hash or salt.
 */
export async function listAllAccounts(): Promise<AdminAccountSummary[]> {
  if (!hasAccountStorage()) return [];
  const keys: string[] = [];
  let cursor = "0";
  let guard = 0;
  do {
    const res = await redis<[string, string[]]>(
      `scan/${cursor}/match/${encodeURIComponent(`${ACCOUNT_PREFIX}*`)}/count/500`,
    );
    const [next, batch] = res?.result ?? ["0", []];
    cursor = typeof next === "string" ? next : "0";
    if (Array.isArray(batch)) keys.push(...batch);
    guard += 1;
  } while (cursor !== "0" && guard < 100);

  const emails = keys.map((k) => k.slice(ACCOUNT_PREFIX.length)).filter(Boolean);
  const summaries = await Promise.all(
    emails.map(async (email): Promise<AdminAccountSummary | null> => {
      const [record, data] = await Promise.all([getAccountRecord(email), getAccountData(email)]);
      if (!record) return null;
      return {
        email: record.email,
        name: record.name,
        phone: record.phone,
        createdAt: record.createdAt,
        verifiedAt: record.verifiedAt,
        routeCount: data.route?.length ?? 0,
        favoriteCount: data.favorites?.length ?? 0,
        itineraryCount: savedItineraryCount(data),
        plan: planOf(record),
      };
    }),
  );
  return summaries
    .filter((s): s is AdminAccountSummary => s !== null)
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

/**
 * Make an account, named by an email address or a phone number.
 *
 * The identifier is checked properly here rather than accepted and puzzled
 * over later: a number too short to dial, or an address with no domain, means
 * a code sent nowhere and somebody waiting for it.
 */
/**
 * @param contactPhone A number to reach them on. Never required, and never
 *   what they sign in with — that is `identifier`. Somebody who signs up with
 *   an email and gives a number has given us a way to ring them about a trip,
 *   not a second account.
 */
export async function createAccount(identifier: string, password: string, name?: string, contactPhone?: string, invitationToken?: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const identity = normalizeIdentity(identifier ?? "");
  if (!identity) {
    return { ok: false as const, error: "Enter an email address or a phone number we can reach you on." };
  }
  // The same rule the reset screen enforces. Signing up accepted a one-letter
  // password while changing it demanded eight, so the weakest passwords on the
  // site were the ones people started with and never changed.
  const problem = passwordProblem(password);
  if (problem) return { ok: false as const, error: problem };
  const normalized = identity.value;
  const existing = await getAccountRecord(normalized);
  if (existing) {
    return {
      ok: false as const,
      error: identity.kind === "phone" ? "An account already exists for that number." : "An account already exists for that email.",
    };
  }
  const salt = randomBytes(16).toString("hex");
  const cleanName = name?.trim();
  const record: AccountRecord = {
    email: normalized,
    identityKind: identity.kind,
    name: cleanName || undefined,
    // Signing in with a number makes it the contact number too — there is no
    // sense asking for it twice.
    // Their sign-in number if that is what they used; otherwise whatever they
    // chose to give us, which may be nothing.
    phone: identity.kind === "phone" ? normalized : contactPhone?.trim() || undefined,
    salt,
    passwordHash: await deriveAccountPassword(password, salt),
    createdAt: new Date().toISOString(),
    verificationRequestedAt: new Date().toISOString(),
  };
  const code = verificationCode();
  record.verificationCodeHash = hashVerificationCode(normalized, code);
  record.verificationCodeExpiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  if (invitationToken) {
    try {
      const outcome = await createInvitedAccount(invitationToken, normalized, JSON.stringify(record), JSON.stringify({ route: [], favorites: [], updatedAt: new Date().toISOString() } satisfies AccountData));
      if (outcome === "invalid") return { ok: false as const, error: "This invitation is no longer available.", code: "invitation" as const };
      if (outcome === "exists") return { ok: false as const, error: "An account already exists. Log in to continue.", code: "exists" as const };
      return { ok: true as const, email: normalized, verificationCode: code, tripVerified: outcome === "trip-created" };
    } catch {
      return { ok: false as const, error: "Account registration is temporarily unavailable. Please try again.", code: "unavailable" as const };
    }
  }
  const saved = await writeJson(accountKey(normalized), record);
  if (!saved) return { ok: false as const, error: "The account could not be created." };
  await writeJson(dataKey(normalized), { route: [], favorites: [], updatedAt: new Date().toISOString() } satisfies AccountData);
  return { ok: true as const, email: normalized, verificationCode: code };
}

/**
 * Sign in with Google, onto the account that is already there.
 *
 * THE OWNER'S DECISION: the same account as the password, not a second one.
 * Somebody who signed up with a password and later presses the Google button
 * lands in the account they already have, with their trips, their notes and
 * their boarding passes in it — they have simply skipped typing the password.
 *
 * The caller must have already established that GOOGLE VERIFIED THE ADDRESS
 * (lib/google-signin.ts refuses otherwise). Everything below rests on it: this
 * hands over an existing account to whoever proved they hold the email.
 *
 * A GOOGLE SIGN-IN ALSO COUNTS AS VERIFYING THE ACCOUNT. An account still
 * waiting on our own six-digit code is verified by this, because Google
 * checking the address is the same evidence the code was asking for and better
 * evidence than a code sitting unread in the same inbox.
 *
 * Google is login-only. New accounts are created through an owner-issued
 * invitation and retain the existing verification and recovery paths.
 */
export async function signInWithGoogle(input: { email: string; name?: string; googleId: string }) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const identity = normalizeIdentity(input.email);
  if (!identity || identity.kind !== "email") return { ok: false as const, error: "Google did not share a usable email address." };
  const normalized = identity.value;
  const now = new Date().toISOString();

  const existing = await getAccountRecord(normalized);
  if (existing) {
    const record: AccountRecord = {
      ...existing,
      // Read from the record and written back whole, so signing in cannot drop
      // the password hash, the plan, or anything else added since.
      name: existing.name || input.name?.trim() || undefined,
      googleLinkedAt: existing.googleLinkedAt ?? now,
      verifiedAt: existing.verifiedAt ?? now,
    };
    // A pending code is spent: it was asking the question Google just answered,
    // and leaving it live is one more live credential for no reason.
    delete record.verificationCodeHash;
    delete record.verificationCodeExpiresAt;
    if (!(await writeJson(accountKey(normalized), record))) {
      return { ok: false as const, error: "Could not sign you in just now. Try again." };
    }
    return { ok: true as const, email: normalized, created: false };
  }

  // SIGN-UP IS OPEN (owner, 19 November 2026), so Google may create the
  // account. Google has already verified the address, so it is verified here
  // too; there is no password until the person sets one through the reset.
  const record: AccountRecord = {
    email: normalized,
    identityKind: "email",
    name: input.name?.trim() || undefined,
    // The hash of nothing, as noPasswordYet describes: no typed password can
    // ever match until the person sets one through "Forgotten password".
    salt: randomBytes(16).toString("hex"),
    passwordHash: randomBytes(32).toString("hex"),
    noPasswordYet: true,
    createdAt: now,
    googleLinkedAt: now,
    verifiedAt: now,
  };
  if (!(await writeJson(accountKey(normalized), record))) {
    return { ok: false as const, error: "Could not create your account just now. Try again." };
  }
  await writeJson(dataKey(normalized), { route: [], favorites: [], updatedAt: now } satisfies AccountData);
  return { ok: true as const, email: normalized, created: true };
}

export async function verifyAccount(email: string, password: string) {
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record) return false;
  return passwordMatches(password, record);
}

export async function verifyAccountStatus(email: string, password: string) {
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record) return { ok: false as const, reason: "missing" as const };
  if (!(await passwordMatches(password, record))) return { ok: false as const, reason: "credentials" as const };
  if (!record.verifiedAt) return { ok: false as const, reason: "unverified" as const, record };
  return { ok: true as const, record };
}

export async function requestPasswordReset(email: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record) return { ok: false as const, error: "We have no account with those details." };
  const code = verificationCode();
  const next: AccountRecord = {
    ...record,
    resetCodeHash: hashVerificationCode(normalized, code),
    resetCodeExpiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  };
  const saved = await writeJson(accountKey(normalized), next);
  if (!saved) return { ok: false as const, error: "The reset code could not be created." };
  return { ok: true as const, email: normalized, resetCode: code };
}

export async function resetPassword(email: string, code: string, newPassword: string) {
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record) return { ok: false as const, error: "We have no account with those details." };
  if (!record.resetCodeHash || !record.resetCodeExpiresAt) return { ok: false as const, error: "No reset code is active. Request a new one." };
  if (new Date(record.resetCodeExpiresAt).getTime() < Date.now()) return { ok: false as const, error: "That reset code has expired. Request a new one." };
  if (hashVerificationCode(normalized, code) !== record.resetCodeHash) return { ok: false as const, error: "That reset code is not correct." };
  const resetProblem = passwordProblem(newPassword);
  if (resetProblem) return { ok: false as const, error: resetProblem };
  const salt = randomBytes(16).toString("hex");
  const next: AccountRecord = {
    ...record,
    salt,
    passwordHash: await deriveAccountPassword(newPassword, salt),
    resetCodeHash: undefined,
    resetCodeExpiresAt: undefined,
  };
  const saved = await writeJson(accountKey(normalized), next);
  if (!saved) return { ok: false as const, error: "The password could not be updated." };
  return { ok: true as const, email: normalized };
}

export async function verifyEmailCode(email: string, code: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record) return { ok: false as const, error: "We have no account with those details." };
  if (!record.verificationCodeHash || !record.verificationCodeExpiresAt) return { ok: false as const, error: "No verification code is active. Request a new one." };
  if (new Date(record.verificationCodeExpiresAt).getTime() < Date.now()) return { ok: false as const, error: "That verification code has expired. Request a new one." };
  if (hashVerificationCode(normalized, code) !== record.verificationCodeHash) return { ok: false as const, error: "That verification code is not correct." };
  const next: AccountRecord = {
    ...record,
    verifiedAt: new Date().toISOString(),
    verificationCodeHash: undefined,
    verificationCodeExpiresAt: undefined,
  };
  const saved = await writeJson(accountKey(normalized), next);
  if (!saved) return { ok: false as const, error: "The account could not be verified." };
  return { ok: true as const, email: normalized };
}

export async function resendVerificationCode(email: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record) return { ok: false as const, error: "We have no account with those details." };
  const code = verificationCode();
  const next: AccountRecord = {
    ...record,
    verificationRequestedAt: new Date().toISOString(),
    verificationCodeHash: hashVerificationCode(normalized, code),
    verificationCodeExpiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
  };
  const saved = await writeJson(accountKey(normalized), next);
  if (!saved) return { ok: false as const, error: "The verification code could not be refreshed." };
  return { ok: true as const, email: normalized, verificationCode: code };
}

export async function isAccountVerified(email: string) {
  const record = await getAccountRecord(email);
  return Boolean(record?.verifiedAt);
}

export async function getAccountData(email: string) {
  const normalized = normalizeId(email);
  const data = await readJson<AccountData>(dataKey(normalized));
  return data ?? { route: [], favorites: [] };
}

export async function saveAccountCollection(email: string, collection: "route" | "favorites", items: SavedPlace[]) {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const current = await getAccountData(normalized);
  const capped = items.slice(0, 200);
  const next: AccountData = {
    ...current,
    [collection]: capped,
    updatedAt: new Date().toISOString(),
  };
  // The route belongs to whichever trip is open. Favorites belong to the
  // person, so they stay outside the trips.
  if (collection === "route") {
    const { trips, activeId } = withTrips(current);
    next.trips = trips.map((t) => (t.id === activeId ? { ...t, route: capped, updatedAt: new Date().toISOString() } : t));
    next.activeTripId = activeId;
  }
  return writeJson(dataKey(normalized), next);
}

// ---- Content library -----------------------------------------------------
//
// A planner's reusable hotels, activities, tours and contacts, and the
// destination packs built from them — scoped to the ACCOUNT rather than one
// trip, since reuse across trips is the entire point. Read-modify-write
// against AccountData.library, the same shape every other per-account
// collection here already keeps.

function libraryId() {
  return randomBytes(6).toString("base64url");
}

export async function getLibrary(email: string): Promise<{ items: LibraryItem[]; packs: LibraryPack[] }> {
  const data = await getAccountData(email);
  return { items: data.library?.items ?? [], packs: data.library?.packs ?? [] };
}

export async function saveLibraryItem(email: string, item: LibraryItem): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const current = await getAccountData(normalized);
  const items = current.library?.items ?? [];
  const now = new Date().toISOString();
  const stamped: LibraryItem = { ...item, id: item.id || libraryId(), savedAt: item.savedAt || now, updatedAt: now };
  const nextItems = items.some((i) => i.id === stamped.id) ? items.map((i) => (i.id === stamped.id ? stamped : i)) : [...items, stamped];
  const next: AccountData = { ...current, library: { items: nextItems, packs: current.library?.packs ?? [] }, updatedAt: now };
  return writeJson(dataKey(normalized), next);
}

export async function deleteLibraryItem(email: string, id: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const current = await getAccountData(normalized);
  const items = (current.library?.items ?? []).filter((i) => i.id !== id);
  // Drop it from any pack that referenced it too, so a pack never quietly
  // points at an item that no longer exists.
  const packs = (current.library?.packs ?? []).map((p) => ({ ...p, itemIds: p.itemIds.filter((x) => x !== id) }));
  const next: AccountData = { ...current, library: { items, packs }, updatedAt: new Date().toISOString() };
  return writeJson(dataKey(normalized), next);
}

export async function saveLibraryPack(email: string, pack: LibraryPack): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const current = await getAccountData(normalized);
  const packs = current.library?.packs ?? [];
  const now = new Date().toISOString();
  const stamped: LibraryPack = { ...pack, id: pack.id || libraryId(), savedAt: pack.savedAt || now, updatedAt: now };
  const nextPacks = packs.some((p) => p.id === stamped.id) ? packs.map((p) => (p.id === stamped.id ? stamped : p)) : [...packs, stamped];
  const next: AccountData = { ...current, library: { items: current.library?.items ?? [], packs: nextPacks }, updatedAt: now };
  return writeJson(dataKey(normalized), next);
}

export async function deleteLibraryPack(email: string, id: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const current = await getAccountData(normalized);
  const packs = (current.library?.packs ?? []).filter((p) => p.id !== id);
  const next: AccountData = { ...current, library: { items: current.library?.items ?? [], packs }, updatedAt: new Date().toISOString() };
  return writeJson(dataKey(normalized), next);
}

/* ---- clients -------------------------------------------------------------
 *
 * Every distinct name typed onto SavedTrip.client, grouped and summarized
 * fresh from the trips themselves (data/clients.ts) — never a second list
 * to keep in sync. The one thing actually stored is a note or preference
 * that belongs to the client rather than any one trip; see AccountData's
 * own comment on `clients` above.
 */

/** Every distinct client on this account's trips, most recent activity
 *  first. */
export async function listClients(email: string, today: string): Promise<ClientSummary[]> {
  const data = await getAccountData(email);
  const { trips } = withTrips(data);
  return clientsFromTrips(
    trips.map((t) => ({ id: t.id, client: t.client, startDate: t.itinerary?.startDate, endDate: t.itinerary?.endDate, updatedAt: t.updatedAt })),
    today,
  );
}

/** One client's own trips, most recently updated first — the same summary
 *  shape the trip list itself uses. */
export async function getClientTrips(email: string, key: string): Promise<TripSummary[]> {
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  return summarize(tripsForClient(trips, key), activeId);
}

/** A client's own notes and preferences, or an empty one if nothing has
 *  been written yet — a screen should always have something to show. */
export async function getClientProfile(email: string, key: string): Promise<ClientProfile> {
  const data = await getAccountData(email);
  return data.clients?.[key] ?? emptyClientProfile(key);
}

/** Save a client's notes/preferences. `key` is trusted from the caller — see
 *  data/clients.ts's clientKey(), which the route computes from the name on
 *  the URL, never anything the client-side request could substitute a
 *  different key for while keeping the visible name the same. */
export async function saveClientProfile(email: string, key: string, patch: { notes?: string; preferences?: string }): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const current = await getAccountData(normalized);
  const now = new Date().toISOString();
  const existing = current.clients?.[key] ?? emptyClientProfile(key);
  const stamped: ClientProfile = { ...existing, ...patch, key, updatedAt: now };
  const next: AccountData = { ...current, clients: { ...current.clients, [key]: stamped }, updatedAt: now };
  return writeJson(dataKey(normalized), next);
}

// ---- Trips -------------------------------------------------------------

function tripId() {
  return randomBytes(6).toString("base64url");
}

/**
 * The account's trips, migrating an older single-itinerary account on read.
 *
 * Nothing is written by this — an account that has never opened the switcher
 * keeps its record exactly as it was, and only starts carrying a `trips` array
 * the first time something is saved.
 */
export function withTrips(data: AccountData): { trips: SavedTrip[]; activeId: string } {
  const existing = data.trips?.filter((t) => t && t.id) ?? [];
  if (existing.length) {
    const activeId = existing.some((t) => t.id === data.activeTripId) ? data.activeTripId! : existing[0].id;
    return { trips: existing, activeId };
  }
  const now = data.updatedAt || new Date().toISOString();
  const itinerary = data.itinerary ?? emptyItinerary();
  const first: SavedTrip = {
    id: tripId(),
    name: itinerary.title?.trim() || "My trip",
    itinerary,
    route: data.route ?? [],
    // The old single share link belongs to this first trip.
    shareId: data.itineraryShareId,
    collaborators: data.itineraryCollaborators ?? [],
    createdAt: now,
    updatedAt: now,
  };
  return { trips: [first], activeId: first.id };
}

export type TripSummary = {
  id: string;
  name: string;
  /** Who it is for, when somebody is planning on another person's behalf. */
  client: string;
  /** The advisor on the trip — the agent the client is dealing with. */
  advisor: string;
  active: boolean;
  /** Stops in the itinerary itself. */
  stops: number;
  /** Places saved to this trip's route but not yet placed on a day. */
  places: number;
  days: number;
  /** The trip's dates, so the account page can say when each one is. */
  startDate: string;
  endDate: string;
  shared: boolean;
  /** The public token when shared, so a screen can build the link to it. */
  shareId?: string;
  updatedAt: string;
  /** Whether this trip's client gets automatic reminders — see lib/trip-reminders.ts. */
  autoReminders: boolean;
  /**
   * Every link this trip has, live or stopped, with whether it has been
   * opened. One entry per link because an advisor who sent three travellers
   * three separate doors needs to know which of the three walked through.
   */
  links: TripLinkStatus[];
};

/** How many days the trip covers, from its dates. Zero until both are set. */
function dayCount(itinerary?: Itinerary): number {
  const start = Date.parse(`${itinerary?.startDate ?? ""}T00:00:00Z`);
  const end = Date.parse(`${itinerary?.endDate ?? ""}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

function summarize(trips: SavedTrip[], activeId: string): TripSummary[] {
  return trips.map((t) => ({
    id: t.id,
    name: t.name,
    client: t.client?.trim() ?? "",
    advisor: t.advisor?.trim() ?? "",
    active: t.id === activeId,
    stops: t.itinerary?.activities?.length ?? 0,
    places: t.route?.length ?? 0,
    days: dayCount(t.itinerary),
    startDate: t.itinerary?.startDate ?? "",
    endDate: t.itinerary?.endDate ?? "",
    shared: Boolean(t.shareId),
    shareId: t.shareId,
    updatedAt: t.updatedAt,
    autoReminders: Boolean(t.autoReminders),
    links: linksOf(t),
  }));
}

export async function getTrips(email: string): Promise<TripSummary[]> {
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  return summarize(trips, activeId);
}

/** One trip's itinerary, or the open one when no id is given. */
export async function getTripItinerary(email: string, id?: string) {
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === (id || activeId)) ?? trips[0];
  return trip
    ? {
        itinerary: trip.itinerary,
        tripId: trip.id,
        tripName: trip.name,
        client: trip.client?.trim() ?? "",
        advisor: trip.advisor?.trim() ?? "",
        shareId: trip.shareId,
      }
    : null;
}

/** How long a client's name may be. It goes on a cover, not in a database. */
export const MAX_TRIP_CLIENT = 60;
/** And an advisor's — the same, it is a name on a screen. */
export const MAX_TRIP_ADVISOR = 60;

/**
 * Say who a trip is for, or clear it.
 *
 * NOT GATED HERE. Whether an account may use this is a question about plans,
 * and this file knows nothing about plans — the check is in the route, which is
 * the door. Storing a name on a trip is harmless; showing it on a document is
 * the part that belongs to Business.
 */
export async function setTripClient(email: string, id: string, client: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === id);
  if (!trip) return { ok: false as const, error: "That trip is gone." };
  const clean = client.trim().slice(0, MAX_TRIP_CLIENT);
  const next = trips.map((t) => (t.id === id ? { ...t, client: clean || undefined, updatedAt: new Date().toISOString() } : t));
  const saved = await writeTrips(email, next, activeId);
  if (!saved) return { ok: false as const, error: "Could not save that." };
  return { ok: true as const, trips: saved, activeId };
}

/**
 * Put an advisor on a trip, or clear it — the agent the client is dealing with.
 *
 * Same shape and same reasoning as setTripClient: not gated here (the route is
 * the door), and it is a name the trip carries, shown to the client in the app.
 */
export async function setTripAdvisor(email: string, id: string, advisor: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === id);
  if (!trip) return { ok: false as const, error: "That trip is gone." };
  const clean = advisor.trim().slice(0, MAX_TRIP_ADVISOR);
  const next = trips.map((t) => (t.id === id ? { ...t, advisor: clean || undefined, updatedAt: new Date().toISOString() } : t));
  const saved = await writeTrips(email, next, activeId);
  if (!saved) return { ok: false as const, error: "Could not save that." };
  return { ok: true as const, trips: saved, activeId };
}

/**
 * Turn a trip's automatic client reminders on or off.
 *
 * NOT GATED HERE, same reasoning as setTripClient — the route is the door.
 * Turning this off does not clear `remindersSent`: turning it back on later
 * must not re-fire a reminder that already went out once.
 */
export async function setTripAutoReminders(email: string, id: string, on: boolean) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === id);
  if (!trip) return { ok: false as const, error: "That trip is gone." };
  const next = trips.map((t) => (t.id === id ? { ...t, autoReminders: on, updatedAt: new Date().toISOString() } : t));
  const saved = await writeTrips(email, next, activeId);
  if (!saved) return { ok: false as const, error: "Could not save that." };
  return { ok: true as const, trips: saved, activeId };
}

/**
 * Mark one automatic reminder as sent, so it never fires twice. Called only
 * from the cron route (app/api/cron/trip-reminders/route.ts), across
 * whichever account actually owns the trip — not a signed-in caller, so
 * there is no route gate to point to here; the cron route's own auth is the
 * only door.
 */
export async function markReminderSent(email: string, id: string, kind: "departure" | "balanceDue", when: string) {
  if (!hasAccountStorage()) return false;
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === id);
  if (!trip) return false;
  const next = trips.map((t) =>
    t.id === id ? { ...t, remindersSent: { ...t.remindersSent, [kind]: when }, updatedAt: new Date().toISOString() } : t,
  );
  return writeTrips(email, next, activeId);
}

/**
 * Record what the advisor earned on this trip, or clear it.
 *
 * Not gated here — the route is the door, same as setTripClient. `cents`
 * null clears the field entirely rather than storing a zero, so "nothing
 * recorded yet" and "recorded as nothing" stay two different things.
 */
export async function setTripCommission(email: string, id: string, cents: number | null, currency: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === id);
  if (!trip) return { ok: false as const, error: "That trip is gone." };
  const clean = currency.trim().slice(0, 3).toUpperCase() || "USD";
  const next = trips.map((t) =>
    t.id === id
      ? {
          ...t,
          commissionCents: cents === null ? undefined : cents,
          commissionCurrency: cents === null ? undefined : clean,
          updatedAt: new Date().toISOString(),
        }
      : t,
  );
  const saved = await writeTrips(email, next, activeId);
  if (!saved) return { ok: false as const, error: "Could not save that." };
  return { ok: true as const, trips: saved, activeId };
}

/**
 * Write the trips back, keeping the legacy fields in step with the open one.
 *
 * Everything outside this file still reads `data.itinerary` and `data.route`,
 * so the open trip is mirrored there on every write. Get that wrong and the
 * print view or a share link quietly shows a different trip than the builder.
 */
function accountWithTrips(current: AccountData, trips: SavedTrip[], activeId: string): AccountData {
  const open = trips.find((t) => t.id === activeId) ?? trips[0];
  return {
    ...current,
    trips,
    activeTripId: open?.id,
    route: open?.route ?? [],
    itinerary: open?.itinerary,
    itineraryShareId: open?.shareId,
    itineraryCollaborators: open?.collaborators ?? [],
    updatedAt: new Date().toISOString(),
  };
}

async function writeTrips(email: string, trips: SavedTrip[], activeId: string) {
  const normalized = normalizeId(email);
  const next = accountWithTrips(await getAccountData(normalized), trips, activeId);
  const ok = await writeJson(dataKey(normalized), next);
  return ok ? summarize(trips, next.activeTripId ?? activeId) : null;
}


const MAX_SAVED_ITINERARIES = 2;

function savedItineraryCount(data: AccountData) {
  const existing = data.trips?.filter((trip) => trip && trip.id).length ?? 0;
  return existing || Number(Boolean(data.itinerary || data.itineraryShareId || data.route?.length));
}

// Compare the exact record read before adding a trip. A concurrent write
// forces a fresh count and retry instead of overwriting the other change.
const ADD_TRIP = `
  local current = redis.call('GET', KEYS[1])
  if (current or '') ~= ARGV[1] then return 0 end
  redis.call('SET', KEYS[1], ARGV[2])
  return 1
`;

async function addAccountTrip(
  email: string,
  build: (trips: SavedTrip[], activeId: string) =>
    { trip: SavedTrip; activeId: string } | { error: string },
  saveError: string,
) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const key = dataKey(normalizeId(email));
  for (let attempt = 0; attempt < 3; attempt++) {
    const record = await redis<string | null>(["GET", key]);
    if (!record || (record.result !== null && typeof record.result !== "string")) break;
    const raw = record.result;
    let data: AccountData;
    try {
      data = raw === null ? { route: [], favorites: [] } : JSON.parse(raw);
    } catch {
      break;
    }
    const count = savedItineraryCount(data);
    if (count >= MAX_SAVED_ITINERARIES) {
      return { ok: false as const, error: "You can keep two itineraries at a time. Delete one before adding another." };
    }
    const { trips, activeId } = count ? withTrips(data) : { trips: [], activeId: "" };
    const addition = build(trips, activeId);
    if ("error" in addition) return { ok: false as const, error: addition.error };
    const nextTrips = [...trips, addition.trip];
    const nextId = addition.activeId || addition.trip.id;
    const next = accountWithTrips(data, nextTrips, nextId);
    const saved = await redis<number>(["EVAL", ADD_TRIP, 1, key, raw ?? "", JSON.stringify(next)]);
    if (saved?.result === 1) {
      return { ok: true as const, trips: summarize(nextTrips, nextId), activeId: nextId };
    }
    if (saved?.result !== 0) break;
  }
  return { ok: false as const, error: saveError };
}

export async function createTrip(email: string, name?: string) {
  return addAccountTrip(email, (trips) => {
    const now = new Date().toISOString();
    const clean = name?.trim() || `Trip ${trips.length + 1}`;
    const trip: SavedTrip = {
      id: tripId(),
      name: clean,
      itinerary: { ...emptyItinerary(), title: clean },
      route: [],
      collaborators: [],
      createdAt: now,
      updatedAt: now,
    };
    return { trip, activeId: trip.id };
  }, "Could not start the trip.");
}

/**
 * Put a trip somebody shared into this account, as a trip of its own.
 *
 * Never over the top of what is already there. Somebody who has spent an hour
 * planning Poland and is then sent a friend's Uman itinerary should end up
 * with two trips, not one — losing the first to gain the second is the worst
 * possible reading of "add this to my account".
 *
 * It is opened straight away, because adding it is how somebody says they want
 * to look at it. The one already open is still there, untouched, in the
 * switcher.
 */
export async function importTrip(email: string, itinerary: Itinerary, name?: string) {
  return addAccountTrip(email, () => {
    const now = new Date().toISOString();
    const clean = (name?.trim() || itinerary.title?.trim() || "Shared trip").slice(0, 80);
    const trip: SavedTrip = {
      id: tripId(),
      name: clean,
      // The copy is theirs. No share link and no collaborators come across — a
      // link handed to them is not a link they may hand on.
      itinerary: { ...itinerary, title: clean, updatedAt: now },
      route: [],
      shareId: undefined,
      collaborators: [],
      createdAt: now,
      updatedAt: now,
    };
    return { trip, activeId: trip.id };
  }, "Could not add the trip.");
}

export async function renameTrip(email: string, id: string, name: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const clean = name.trim();
  if (!clean) return { ok: false as const, error: "Give the trip a name." };
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  if (!trips.some((t) => t.id === id)) return { ok: false as const, error: "That trip is gone." };
  const next = trips.map((t) =>
    t.id === id
      ? { ...t, name: clean, itinerary: { ...t.itinerary, title: clean }, updatedAt: new Date().toISOString() }
      : t,
  );
  const saved = await writeTrips(email, next, activeId);
  if (!saved) return { ok: false as const, error: "Could not rename the trip." };
  return { ok: true as const, trips: saved, activeId };
}

export async function switchTrip(email: string, id: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const data = await getAccountData(email);
  const { trips } = withTrips(data);
  if (!trips.some((t) => t.id === id)) return { ok: false as const, error: "That trip is gone." };
  const saved = await writeTrips(email, trips, id);
  if (!saved) return { ok: false as const, error: "Could not open that trip." };
  return { ok: true as const, trips: saved, activeId: id };
}

export async function duplicateTrip(email: string, id: string) {
  return addAccountTrip(email, (trips, activeId) => {
    const source = trips.find((t) => t.id === id);
    if (!source) return { error: "That trip is gone." };
    const now = new Date().toISOString();
    const name = `${source.name} (copy)`;
    const copy: SavedTrip = {
      id: tripId(),
      name,
      // The client comes across. A copy is a copy — an agent duplicating a trip
      // for a different family renames both, and having to retype the name they
      // meant to keep is the more annoying of the two mistakes.
      client: source.client,
      itinerary: { ...source.itinerary, title: name },
      route: [...(source.route ?? [])],
      // A copy is not shared. Handing someone a link to one trip should not
      // hand them every copy of it made afterwards.
      shareId: undefined,
      collaborators: [],
      createdAt: now,
      updatedAt: now,
    };
    return { trip: copy, activeId: activeId };
  }, "Could not copy the trip.");
}

export async function deleteTrip(email: string, id: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  if (trips.length <= 1) return { ok: false as const, error: "This is your only trip. Start another one first." };
  const going = trips.find((t) => t.id === id);
  if (!going) return { ok: false as const, error: "That trip is already gone." };
  // Take its share link down with it, or the link would keep resolving to the
  // account and show whatever trip happened to be open.
  if (going.shareId) await deleteKey(shareKey(going.shareId));
  for (const collaborator of readCollaborators(going.collaborators)) {
    await removeFromSharedWith(collaborator.person, normalized);
  }
  const remaining = trips.filter((t) => t.id !== id);
  const nextActive = activeId === id ? remaining[0].id : activeId;
  const saved = await writeTrips(normalized, remaining, nextActive);
  if (!saved) return { ok: false as const, error: "Could not delete the trip." };
  return { ok: true as const, trips: saved, activeId: nextActive };
}

// ---- Templates -----------------------------------------------------------

/**
 * The account's templates, carrying an older account's inline ones into the
 * shared store (lib/trip-templates-store.ts) the first time they are read.
 *
 * Nothing is written here for an account whose store is already populated —
 * this only fires once, for a template saved before the store existed, and
 * writes the carried-over copy back so the next read finds it in the store
 * directly rather than repeating the migration.
 */
async function currentTemplates(email: string): Promise<SavedTemplate[]> {
  const fromStore = await readTemplatesStore(email);
  if (fromStore.length) return fromStore;
  const data = await getAccountData(email);
  const legacy = data.templates?.filter((t) => t && t.id) ?? [];
  if (legacy.length) await writeTemplatesStore(email, legacy);
  return legacy;
}

export async function getTemplates(email: string): Promise<SavedTemplate[]> {
  const templates = await currentTemplates(email);
  return templates.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** How long a template's name may be — a label on a list, not a document. */
export const MAX_TEMPLATE_NAME = 80;
const MAX_TEMPLATES = 25;

/**
 * Save one of the account's own trips as a reusable shape.
 *
 * See lib/trip-templates.ts for exactly what survives — the places, the
 * order, the pacing, where to sleep — and what does not: no traveler names,
 * no flights, no booking references or attachments, nothing that belonged to
 * the one client this trip was actually built for.
 */
export async function saveTripAsTemplate(email: string, id: string, name: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const clean = name.trim().slice(0, MAX_TEMPLATE_NAME);
  if (!clean) return { ok: false as const, error: "Give the template a name." };
  const data = await getAccountData(email);
  const { trips } = withTrips(data);
  const trip = trips.find((t) => t.id === id);
  if (!trip) return { ok: false as const, error: "That trip is gone." };
  const templates = await currentTemplates(email);
  if (templates.length >= MAX_TEMPLATES) {
    return { ok: false as const, error: `That is ${MAX_TEMPLATES} templates already. Delete one first.` };
  }
  const template: SavedTemplate = {
    id: tripId(),
    name: clean,
    itinerary: templateFromTrip(trip.itinerary, clean, tripId),
    createdAt: new Date().toISOString(),
  };
  const next = [...templates, template];
  const saved = await writeTemplatesStore(email, next);
  if (!saved) return { ok: false as const, error: "Could not save the template." };
  return { ok: true as const, templates: next };
}

export async function renameTemplate(email: string, id: string, name: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const clean = name.trim().slice(0, MAX_TEMPLATE_NAME);
  if (!clean) return { ok: false as const, error: "Give the template a name." };
  const templates = await currentTemplates(email);
  if (!templates.some((t) => t.id === id)) return { ok: false as const, error: "That template is gone." };
  const next = templates.map((t) => (t.id === id ? { ...t, name: clean, itinerary: { ...t.itinerary, title: clean } } : t));
  const saved = await writeTemplatesStore(email, next);
  if (!saved) return { ok: false as const, error: "Could not rename the template." };
  return { ok: true as const, templates: next };
}

export async function deleteTemplate(email: string, id: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const templates = await currentTemplates(email);
  if (!templates.some((t) => t.id === id)) return { ok: false as const, error: "That template is already gone." };
  const next = templates.filter((t) => t.id !== id);
  const saved = await writeTemplatesStore(email, next);
  if (!saved) return { ok: false as const, error: "Could not delete the template." };
  return { ok: true as const, templates: next };
}

/**
 * A saved template, brought back as a real trip on the dates a new client
 * actually needs — opened straight away, the same way a shared trip is
 * (importTrip above): adding one is how somebody says they want to look at
 * it, and the trip already open stays untouched in the switcher.
 */
export async function startTripFromTemplate(email: string, templateId: string, name: string, startDate: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const template = (await currentTemplates(email)).find((t) => t.id === templateId);
  if (!template) return { ok: false as const, error: "That template is gone." };
  return addAccountTrip(email, () => {
    const now = new Date().toISOString();
    const clean = (name.trim() || template.name).slice(0, 80);
    const itinerary = tripFromTemplate(template.itinerary, clean, startDate, tripId);
    const trip: SavedTrip = {
      id: tripId(),
      name: clean,
      itinerary: { ...itinerary, updatedAt: now },
      route: [],
      collaborators: [],
      createdAt: now,
      updatedAt: now,
    };
    return { trip, activeId: trip.id };
  }, "Could not start the trip.");
}

/** Save an itinerary into one trip, or into the open one. */
export async function saveAccountItinerary(email: string, itinerary: Itinerary, id?: string) {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  if (id && !trips.some((t) => t.id === id)) return false;
  const targetId = id ?? activeId;
  const target = trips.find((t) => t.id === targetId);
  const now = new Date().toISOString();
  const stamped = { ...itinerary, updatedAt: now };

  // A shared trip has someone else watching it — a client on a per-trip code,
  // family on a group link. When the plan they were handed moves, record it on
  // the Changes feed so they see WHAT changed, not just a silently different
  // itinerary the next time they open the app. A trip nobody has been given a
  // link to has no such audience, so its edits are logged for no one.
  const change = target?.shareId ? summarizeItineraryChange(target.itinerary, stamped) : null;

  const next = trips.map((t) => {
    if (t.id !== targetId) return t;
    const withPlan = { ...t, itinerary: stamped, name: stamped.title?.trim() || t.name, updatedAt: now };
    if (change) withPlan.alerts = coalesceItineraryChange(t.alerts ?? [], change, now, tripAlertId);
    return withPlan;
  });
  const saved = Boolean(await writeTrips(normalized, next, activeId));
  if (saved && change && target?.shareId) await queueTripUpdatePush(normalized, targetId, target.shareId, stamped.title?.trim() || target.name, change);
  return saved;
}

/**
 * The Android app's "trip updated" push (push-server-needs.md §3.2) — only
 * when FCM is configured, after the response where there is one, at most one
 * per trip per 5 minutes (lib/fcm-notify.ts). Only the organizer's own edits
 * reach here; a traveler's own action never does. Never fails the save.
 */
async function queueTripUpdatePush(owner: string, tripId: string, shareId: string, tripName: string | undefined, change: ItineraryChange): Promise<void> {
  if (!process.env.FCM_SERVICE_ACCOUNT_JSON) return;
  const run = async () => {
    const [{ tripGroup }, { notifyTripUpdatePush }] = await Promise.all([import("@/lib/traveler-identity"), import("@/lib/fcm-notify")]);
    await notifyTripUpdatePush({ group: await tripGroup(owner, tripId), shareId, title: tripName || "Your trip", summary: change.note || change.title });
  };
  try {
    const { after } = await import("next/server");
    after(() => run().catch(() => undefined));
  } catch {
    await run().catch(() => undefined);
  }
}

const SUPPORT_TRIP_SECONDS = 3600;

export type SupportTripSnapshot = {
  startDate: string;
  endDate: string;
  flights: Pick<Itinerary["flights"][number], "from" | "to" | "date" | "departTime" | "arriveTime">[];
  lodging: Pick<Itinerary["lodging"][number], "name" | "checkIn" | "checkOut">[];
  activities: Pick<Itinerary["activities"][number], "name" | "date" | "startTime">[];
};

function supportTripKey(code: string) {
  return `white-glove:support-trip:${createHash("sha256").update(code).digest("hex")}`;
}

export async function createSupportTripCode(email: string, id: string) {
  const owner = normalizeId(email);
  const trip = (await getAccountData(owner)).trips?.find((item) => item.id === id);
  if (!trip) return null;
  const { startDate, endDate, flights, lodging, activities } = trip.itinerary;
  const snapshot: SupportTripSnapshot = {
    startDate,
    endDate,
    flights: flights.map(({ from, to, date, departTime, arriveTime }) => ({ from, to, date, departTime, arriveTime })),
    lodging: lodging.map(({ name, checkIn, checkOut }) => ({ name, checkIn, checkOut })),
    activities: activities.map(({ name, date, startTime }) => ({ name, date, startTime })),
  };
  const code = randomBytes(18).toString("base64url");
  const saved = await redis<string>([
    "SET", supportTripKey(code), JSON.stringify({ owner, snapshot }), "EX", SUPPORT_TRIP_SECONDS, "NX",
  ]);
  return saved?.result === "OK" ? code : null;
}

export async function revokeSupportTripCode(email: string, code: string) {
  if (!/^[A-Za-z0-9_-]{24}$/.test(code)) return false;
  const result = await redis<number>(["EVAL", `
    local value = redis.call('GET', KEYS[1])
    if not value then return 1 end
    if cjson.decode(value).owner ~= ARGV[1] then return 0 end
    return redis.call('DEL', KEYS[1])
  `, 1, supportTripKey(code), normalizeId(email)]);
  return result?.result === 1;
}

export async function openSupportTripCode(code: string, staff: string) {
  if (!/^[A-Za-z0-9_-]{24}$/.test(code)) return null;
  const key = supportTripKey(code);
  const result = await redis<string | null>(["EVAL", `
    local value = redis.call('GET', KEYS[1])
    if not value then return false end
    redis.call('DEL', KEYS[1])
    return value
  `, 1, key]);
  if (typeof result?.result !== "string") return null;
  console.info("[support-trip] opened", { staff, grant: key.slice(-16), at: new Date().toISOString() });
  return (JSON.parse(result.result) as { snapshot: SupportTripSnapshot }).snapshot;
}

// ---- Proposals ----------------------------------------------------------
//
// A proposal lives on the trip it belongs to (SavedTrip.proposal), read and
// written the same read-modify-write way the itinerary itself is. Its own
// public link (proposalShareId) is separate from the itinerary's, resolved
// through its own reverse-index key — a client may hold a proposal link
// before the trip has an itinerary worth sharing at all.

function proposalId() {
  return randomBytes(6).toString("base64url");
}

function proposalShareKey(shareId: string) {
  return `white-glove:proposal-share:${shareId}`;
}

/** One trip's proposal, or null if the planner hasn't started one. */
export async function getProposal(email: string, tripId: string): Promise<Proposal | null> {
  const data = await getAccountData(email);
  const trip = withTrips(data).trips.find((t) => t.id === tripId);
  return trip?.proposal ?? null;
}

/** Create or overwrite a trip's proposal. */
export async function saveProposal(email: string, tripId: string, proposal: Proposal): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  if (!trips.some((t) => t.id === tripId)) return false;
  const stamped: Proposal = { ...proposal, id: proposal.id || proposalId(), updatedAt: new Date().toISOString() };
  const next = trips.map((t) => (t.id === tripId ? { ...t, proposal: stamped, updatedAt: new Date().toISOString() } : t));
  return Boolean(await writeTrips(normalized, next, activeId));
}

/**
 * Move a trip between the only two stages a planner ever sets by hand —
 * inquiry and active planning, before a proposal exists. See
 * data/trip-pipeline.ts for why nothing past this is stored rather than
 * derived.
 */
export async function savePipelineStage(email: string, tripId: string, stage: ManualTripStage): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return false;
  const activity = withActivity(trip.activity ?? [], activityEntry("stage_changed", `Moved to ${stage === "planning" ? "Planning" : "Inquiry"}.`));
  const next = trips.map((t) => (t.id === tripId ? { ...t, pipelineStage: stage, activity, updatedAt: new Date().toISOString() } : t));
  return Boolean(await writeTrips(normalized, next, activeId));
}

/** Mark that a post-trip rating request has gone out for this trip — see
 *  data/trip-reminders.ts's trip_completed_no_rating_sent. */
export async function markRatingRequestSent(email: string, tripId: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  if (!trips.some((t) => t.id === tripId)) return false;
  const next = trips.map((t) => (t.id === tripId ? { ...t, ratingRequestSentAt: new Date().toISOString(), updatedAt: new Date().toISOString() } : t));
  return Boolean(await writeTrips(normalized, next, activeId));
}

// ---- Payments --------------------------------------------------------
//
// A trip's payment balance — total, split, schedule and ledger. See
// data/trip-payments.ts for the shape and every pure computation on it
// (paid/remaining/collected/outstanding); this file only ever reads and
// writes the whole TripBalance object, the same read-modify-write every
// other per-trip record here uses.

/** One trip's payment balance, or null if the planner hasn't set one up. */
export async function getBalance(email: string, tripId: string): Promise<TripBalance | null> {
  const data = await getAccountData(email);
  const trip = withTrips(data).trips.find((t) => t.id === tripId);
  return trip?.balance ?? null;
}

/** Create or overwrite a trip's balance — the planner's own setup, never a payment itself. */
export async function saveBalance(email: string, tripId: string, balance: TripBalance): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  if (!trips.some((t) => t.id === tripId)) return false;
  const next = trips.map((t) => (t.id === tripId ? { ...t, balance, updatedAt: new Date().toISOString() } : t));
  return Boolean(await writeTrips(normalized, next, activeId));
}

/**
 * Append one real payment attempt to the ledger — IDEMPOTENT: if a record
 * with this exact stripePaymentIntentId is already there, this is a no-op
 * that still returns true, rather than a second row. This is the actual
 * guarantee behind "duplicate requests/webhooks cannot record duplicate
 * payments" — a Stripe webhook retried, or delivered twice, changes nothing
 * the second time.
 */
export async function recordPayment(ownerEmail: string, tripId: string, record: PaymentRecord): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(ownerEmail);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return false;
  const balance: TripBalance = trip.balance ?? { currency: record.currency, splitMode: "equal", assignments: [], schedule: [], showTotalToTravelers: false, payments: [] };
  const merged = mergePaymentRecord(balance.payments, record);
  // Nothing changed — a genuine duplicate, or a stale failure after success.
  // Idempotent success, exactly as a retried webhook expects.
  if (!merged) return true;
  // A settled charge is worth a line in the trip's feed; a declined attempt is
  // not (the ledger keeps it, but it isn't something that happened to the trip).
  const activity =
    record.status === "succeeded"
      ? withActivity(trip.activity ?? [], activityEntry("payment_received", `Payment received: ${formatCents(record.amountCents, record.currency)}.`))
      : trip.activity;
  const next = trips.map((t) =>
    t.id === tripId
      ? { ...t, balance: { ...balance, payments: merged }, ...(activity ? { activity } : {}), updatedAt: new Date().toISOString() }
      : t,
  );
  return Boolean(await writeTrips(normalized, next, activeId));
}

// ---- Commission ------------------------------------------------------------
//
// What the agency earns from a trip's suppliers — a different ledger from
// the payment balance above (a client's money). See data/trip-commission.ts.

function commissionId() {
  return randomBytes(6).toString("base64url");
}

/** One trip's commission ledger — every supplier booking logged so far. */
export async function getCommissions(email: string, tripId: string): Promise<CommissionRecord[]> {
  const data = await getAccountData(email);
  return withTrips(data).trips.find((t) => t.id === tripId)?.commissions ?? [];
}

/** Add or update one supplier booking's commission record. */
export async function saveCommissionRecord(email: string, tripId: string, record: CommissionRecord): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return false;
  const now = new Date().toISOString();
  const existing = trip.commissions ?? [];
  const stamped: CommissionRecord = { ...record, id: record.id || commissionId(), createdAt: record.createdAt || now, updatedAt: now };
  const nextRecords = existing.some((r) => r.id === stamped.id)
    ? existing.map((r) => (r.id === stamped.id ? stamped : r))
    : [...existing, stamped];
  const next = trips.map((t) => (t.id === tripId ? { ...t, commissions: nextRecords, updatedAt: now } : t));
  return Boolean(await writeTrips(normalized, next, activeId));
}

/** Remove one supplier booking's commission record. */
export async function deleteCommissionRecord(email: string, tripId: string, id: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return false;
  const nextRecords = (trip.commissions ?? []).filter((r) => r.id !== id);
  const next = trips.map((t) => (t.id === tripId ? { ...t, commissions: nextRecords, updatedAt: new Date().toISOString() } : t));
  return Boolean(await writeTrips(normalized, next, activeId));
}

/**
 * Every trip that has at least one commission record — the agency-wide
 * rollup. One row per trip, not per booking: a trip with three supplier
 * bookings is one line here, the same way the pipeline is one line per
 * trip regardless of how many stops are on it.
 */
export async function listCommissionSummaries(email: string): Promise<
  Array<{ tripId: string; tripName: string; client: string; records: CommissionRecord[] }>
> {
  const data = await getAccountData(email);
  const { trips } = withTrips(data);
  return trips
    .filter((t) => (t.commissions?.length ?? 0) > 0)
    .map((t) => ({ tripId: t.id, tripName: t.name, client: t.client?.trim() ?? "", records: t.commissions ?? [] }));
}

// ---- Activity ---------------------------------------------------------------
//
// A trip's own feed of what actually happened — see data/trip-activity.ts.
// Entries are appended by the actions below that already touch the trip
// (a payment recorded, a proposal answered, an add-on answered, a stage
// changed by hand); nothing reads this file's writes as an occasion to log
// something itself, so there is exactly one place each kind of entry is
// ever written.

function activityId() {
  return randomBytes(6).toString("base64url");
}

function activityEntry(kind: ActivityEntry["kind"], message: string): ActivityEntry {
  return { id: activityId(), kind, message, at: new Date().toISOString() };
}

/** One trip's activity feed, most recent first. */
export async function getActivity(email: string, tripId: string): Promise<ActivityEntry[]> {
  const data = await getAccountData(email);
  const trip = withTrips(data).trips.find((t) => t.id === tripId);
  return [...(trip?.activity ?? [])].reverse();
}

/**
 * Append one entry to a trip's activity feed, on its own — used by an
 * action (like a proposal being answered) whose own save function already
 * exists and shouldn't have to know about logging. A second small write
 * right after the first, the same trade-off the itinerary comment
 * notification already makes for its own email.
 */
async function appendActivity(email: string, tripId: string, kind: ActivityEntry["kind"], message: string): Promise<void> {
  if (!hasAccountStorage()) return;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return;
  const activity = withActivity(trip.activity ?? [], activityEntry(kind, message));
  const next = trips.map((t) => (t.id === tripId ? { ...t, activity } : t));
  await writeTrips(normalized, next, activeId);
}

/** Log that the planner sent the proposal — called from the route that sets
 *  its status to "sent", the one place that happens by hand. */
export async function logProposalSent(email: string, tripId: string): Promise<void> {
  await appendActivity(email, tripId, "proposal_sent", "Sent the proposal to the client.");
}

// ---- Add-ons ---------------------------------------------------------------
//
// Optional extras offered on top of a confirmed trip — see data/trip-addons.ts
// for why this is kept separate from a proposal's components. Shared the
// same way a proposal is: its own public link, its own reverse-index key, a
// client answering through that link and nothing else.

function addonId() {
  return randomBytes(6).toString("base64url");
}

function addonsShareKey(shareId: string) {
  return `white-glove:addons-share:${shareId}`;
}

/** Every add-on offered on this trip. */
export async function getAddons(email: string, tripId: string): Promise<AddonItem[]> {
  const data = await getAccountData(email);
  return withTrips(data).trips.find((t) => t.id === tripId)?.addons ?? [];
}

/** Add or update one add-on. */
export async function saveAddonItem(email: string, tripId: string, item: AddonItem): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return false;
  const now = new Date().toISOString();
  const existing = trip.addons ?? [];
  const stamped: AddonItem = { ...item, id: item.id || addonId(), createdAt: item.createdAt || now, updatedAt: now };
  const nextItems = existing.some((i) => i.id === stamped.id)
    ? existing.map((i) => (i.id === stamped.id ? stamped : i))
    : [...existing, stamped];
  const next = trips.map((t) => (t.id === tripId ? { ...t, addons: nextItems, updatedAt: now } : t));
  return Boolean(await writeTrips(normalized, next, activeId));
}

/** Remove one add-on. */
export async function deleteAddonItem(email: string, tripId: string, id: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return false;
  const nextItems = (trip.addons ?? []).filter((i) => i.id !== id);
  const next = trips.map((t) => (t.id === tripId ? { ...t, addons: nextItems, updatedAt: new Date().toISOString() } : t));
  return Boolean(await writeTrips(normalized, next, activeId));
}

/** The add-ons list's public link — created once, reused after. */
export async function ensureAddonsShare(email: string, tripId: string): Promise<string | null> {
  if (!hasAccountStorage()) return null;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return null;
  if (trip.addonsShareId) {
    await writeJson(addonsShareKey(trip.addonsShareId), { ownerEmail: normalized, tripId, createdAt: new Date().toISOString() });
    return trip.addonsShareId;
  }
  const token = shareToken();
  const wrote = await writeJson(addonsShareKey(token), { ownerEmail: normalized, tripId, createdAt: new Date().toISOString() });
  if (!wrote) return null;
  const next = trips.map((t) => (t.id === tripId ? { ...t, addonsShareId: token, updatedAt: new Date().toISOString() } : t));
  const saved = await writeTrips(normalized, next, activeId);
  return saved ? token : null;
}

/** An add-ons list by its public token. */
export async function getSharedAddons(shareId: string) {
  const rec = await readJson<{ ownerEmail: string; tripId: string }>(addonsShareKey(shareId));
  if (!rec) return null;
  const data = await getAccountData(rec.ownerEmail);
  const trip = withTrips(data).trips.find((t) => t.id === rec.tripId);
  if (!trip) return null;
  const record = await getAccountRecord(rec.ownerEmail);
  return { items: trip.addons ?? [], tripName: trip.client || trip.name, ownerName: record?.name, advisor: trip.advisor };
}

/**
 * What a client may do with an add-on from its public link — accept or
 * decline one, never more. Answering one that isn't on the list, or one
 * already answered, is refused rather than silently overwritten.
 */
export async function applyAddonClientAction(
  shareId: string,
  itemId: string,
  accepted: boolean,
): Promise<{ items: AddonItem[]; ownerEmail: string; tripName: string; addon: AddonItem } | null> {
  const rec = await readJson<{ ownerEmail: string; tripId: string }>(addonsShareKey(shareId));
  if (!rec) return null;
  const normalized = normalizeId(rec.ownerEmail);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === rec.tripId);
  if (!trip) return null;
  const existing = trip.addons ?? [];
  const found = existing.find((i) => i.id === itemId);
  if (!found || found.status !== "offered") return null;
  const now = new Date().toISOString();
  const answered: AddonItem = { ...found, status: accepted ? "accepted" : "declined", respondedAt: now, updatedAt: now };
  const items = existing.map((i) => (i.id === itemId ? answered : i));
  const activity = withActivity(
    trip.activity ?? [],
    activityEntry(accepted ? "addon_accepted" : "addon_declined", `${accepted ? "Accepted" : "Declined"} the add-on: ${answered.name}.`),
  );
  const next = trips.map((t) => (t.id === rec.tripId ? { ...t, addons: items, activity, updatedAt: now } : t));
  const ok = await writeTrips(normalized, next, activeId);
  return ok ? { items, ownerEmail: rec.ownerEmail, tripName: trip.client || trip.name, addon: answered } : null;
}

// ---- Packing list -----------------------------------------------------------
//
// An AI-suggested checklist for a trip — see data/packing-list.ts and
// lib/packing-ai.ts. Generated on request, never automatically: a trip
// still being planned would just get regenerated against every edit for no
// reason nobody asked for.

function packingItemId() {
  return randomBytes(6).toString("base64url");
}

/** A short summary of what the trip actually is, for the AI prompt and for
 *  tripSignature() — destinations from where flights land and where the
 *  traveler sleeps, since neither alone is always present. */
function packingSummary(itinerary: Itinerary) {
  const destinations = Array.from(
    new Set([...itinerary.flights.map((f) => f.to).filter(Boolean), ...itinerary.lodging.map((l) => l.name).filter(Boolean)]),
  );
  const stops = [...itinerary.lodging.map((l) => l.name), ...itinerary.activities.map((a) => a.name)].filter(Boolean);
  return { destinations, startDate: itinerary.startDate, endDate: itinerary.endDate, stops, activityCount: itinerary.activities.length };
}

/** The trip's current packing list, or null if none has been generated yet. */
export async function getPackingList(email: string, tripId: string): Promise<PackingList | null> {
  const data = await getAccountData(email);
  return withTrips(data).trips.find((t) => t.id === tripId)?.packingList ?? null;
}

/**
 * Ask the AI for a fresh packing list and save it, replacing whatever was
 * there before. Returns null when no provider is configured or every
 * provider failed — the caller says so rather than saving an empty list
 * over a real one.
 */
export async function generatePackingList(email: string, tripId: string): Promise<PackingList | null> {
  if (!hasAccountStorage()) return null;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return null;
  const summary = packingSummary(trip.itinerary);
  const suggestions = await suggestPackingList(summary);
  if (suggestions === null) return null;
  const list: PackingList = {
    items: suggestions.map((s) => ({ id: packingItemId(), label: s.label, category: s.category, checked: false })),
    generatedAt: new Date().toISOString(),
    forSignature: tripSignature(summary),
  };
  const next = trips.map((t) => (t.id === tripId ? { ...t, packingList: list, updatedAt: new Date().toISOString() } : t));
  const ok = await writeTrips(normalized, next, activeId);
  return ok ? list : null;
}

/** Check or uncheck one item — never regenerates the list. */
export async function togglePackingItem(email: string, tripId: string, itemId: string, checked: boolean): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip?.packingList) return false;
  const list: PackingList = { ...trip.packingList, items: trip.packingList.items.map((i) => (i.id === itemId ? { ...i, checked } : i)) };
  const next = trips.map((t) => (t.id === tripId ? { ...t, packingList: list, updatedAt: new Date().toISOString() } : t));
  return Boolean(await writeTrips(normalized, next, activeId));
}

/** The trip's current signature, for the caller to check staleness against
 *  a saved list's forSignature without duplicating packingSummary's logic. */
export function currentPackingSignature(itinerary: Itinerary): string {
  return tripSignature(packingSummary(itinerary));
}

// ---- Itinerary optimization --------------------------------------------------
//
// AI suggestions on an itinerary's own pacing and flow — see
// data/itinerary-optimization.ts for why this is kept separate from
// buildDays()'s own deterministic warnings.

function optimizationId() {
  return randomBytes(6).toString("base64url");
}

/**
 * The day-by-day plain-text summary handed to the AI — every day's date,
 * what's scheduled, how much free time and travel time it has, and
 * buildDays()'s own warnings. Built from the same computation the planner's
 * own itinerary builder already draws its day view from, not a second
 * reading of the raw flights/lodging/activities.
 */
function optimizationSummary(itinerary: Itinerary): string {
  const days = buildDays(itinerary);
  return days
    .map((day) => {
      const lines = [`Day ${day.index + 1} (${day.date}):`];
      for (const j of day.flightsDeparting) lines.push(`  Flight departs: ${flightRouteLabel(j)}`);
      for (const j of day.flightsArriving) lines.push(`  Flight arrives: ${flightRouteLabel(j)}`);
      if (day.lodging) lines.push(`  Sleeping at: ${day.lodging.name}`);
      for (const a of day.activities) lines.push(`  Stop: ${a.name}${a.startTime ? ` at ${a.startTime}` : ""}`);
      lines.push(`  Free hours: ${day.freeHours ?? "?"}, travel hours: ${day.travelHours.toFixed(1)}`);
      if (day.warnings.length > 0) lines.push(`  Known conflicts: ${day.warnings.join("; ")}`);
      return lines.join("\n");
    })
    .join("\n\n");
}

/** The trip's current pacing/flow suggestions, or null if none generated yet. */
export async function getOptimization(email: string, tripId: string): Promise<OptimizationResult | null> {
  const data = await getAccountData(email);
  return withTrips(data).trips.find((t) => t.id === tripId)?.optimization ?? null;
}

/**
 * The itinerary's current signature, for the caller to check a saved
 * result's staleness against without duplicating optimizationSummary's
 * reasoning about what the itinerary "is".
 */
export function currentOptimizationSignature(itinerary: Itinerary): string {
  return itinerarySignature(itinerary);
}

/**
 * Ask the AI for fresh pacing suggestions and save them, replacing whatever
 * was there before. Returns null when no provider is configured or every
 * provider failed — an itinerary the model genuinely found nothing to flag
 * on still saves (as an empty list), which is a real result, not a failure.
 */
export async function generateOptimization(email: string, tripId: string): Promise<OptimizationResult | null> {
  if (!hasAccountStorage()) return null;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return null;
  const messages = await suggestItineraryOptimizations(optimizationSummary(trip.itinerary));
  if (messages === null) return null;
  const result: OptimizationResult = {
    suggestions: messages.map((message) => ({ id: optimizationId(), message, dismissed: false })),
    generatedAt: new Date().toISOString(),
    forSignature: itinerarySignature(trip.itinerary),
  };
  const next = trips.map((t) => (t.id === tripId ? { ...t, optimization: result, updatedAt: new Date().toISOString() } : t));
  const ok = await writeTrips(normalized, next, activeId);
  return ok ? result : null;
}

/** Dismiss (or restore) one suggestion — never regenerates the list. */
export async function setOptimizationDismissed(email: string, tripId: string, suggestionId: string, dismissed: boolean): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip?.optimization) return false;
  const result = dismissSuggestion(trip.optimization, suggestionId, dismissed);
  const next = trips.map((t) => (t.id === tripId ? { ...t, optimization: result, updatedAt: new Date().toISOString() } : t));
  return Boolean(await writeTrips(normalized, next, activeId));
}

// ---- Itinerary translation --------------------------------------------------
//
// A read-out of an itinerary's free text in another language — see
// data/itinerary-translation.ts for exactly what is and is not translated.

/** Every translatable field on the itinerary, with its own id — the
 *  payload lib/itinerary-translation-ai.ts translates and hands back
 *  matched by id. */
function translatableFields(itinerary: Itinerary): TranslationField[] {
  const fields: TranslationField[] = [];
  if (itinerary.title?.trim()) fields.push({ id: "title", text: itinerary.title.trim() });
  for (const a of itinerary.activities) {
    if (a.name?.trim()) fields.push({ id: `activity:${a.id}:name`, text: a.name.trim() });
    if (a.notes?.trim()) fields.push({ id: `activity:${a.id}:notes`, text: a.notes.trim() });
  }
  for (const l of itinerary.lodging) {
    if (l.notes?.trim()) fields.push({ id: `lodging:${l.id}:notes`, text: l.notes.trim() });
  }
  for (const f of itinerary.flights) {
    if (f.notes?.trim()) fields.push({ id: `flight:${f.id}:notes`, text: f.notes.trim() });
  }
  return fields;
}

/** The trip's saved translation for one language, or null if none yet. */
export async function getTranslation(email: string, tripId: string, language: string): Promise<TranslatedItinerary | null> {
  const data = await getAccountData(email);
  const trip = withTrips(data).trips.find((t) => t.id === tripId);
  return trip?.translations?.[language] ?? null;
}

/**
 * Translate the itinerary's free text into a language and save it,
 * replacing whatever was saved for that language before. Returns null when
 * no provider is configured or every provider failed.
 */
export async function generateTranslation(email: string, tripId: string, language: string): Promise<TranslatedItinerary | null> {
  if (!hasAccountStorage()) return null;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return null;

  const fields = translatableFields(trip.itinerary);
  const translated = await translateFields(language, fields);
  if (translated === null) return null;

  const result: TranslatedItinerary = { ...emptyTranslation(language), generatedAt: new Date().toISOString(), forSignature: itinerarySignature(trip.itinerary) };
  result.title = translated.get("title");
  for (const a of trip.itinerary.activities) {
    const name = translated.get(`activity:${a.id}:name`);
    const notes = translated.get(`activity:${a.id}:notes`);
    if (name || notes) result.activities[a.id] = { name, notes };
  }
  for (const l of trip.itinerary.lodging) {
    const notes = translated.get(`lodging:${l.id}:notes`);
    if (notes) result.lodging[l.id] = { notes };
  }
  for (const f of trip.itinerary.flights) {
    const notes = translated.get(`flight:${f.id}:notes`);
    if (notes) result.flights[f.id] = { notes };
  }

  const nextTranslations = { ...(trip.translations ?? {}), [language]: result };
  const next = trips.map((t) => (t.id === tripId ? { ...t, translations: nextTranslations, updatedAt: new Date().toISOString() } : t));
  const ok = await writeTrips(normalized, next, activeId);
  return ok ? result : null;
}

// ---- Advisor welcome video ---------------------------------------------------
//
// A short video greeting on a trip's proposal — see data/advisor-welcome.ts.
// The file itself lives in lib/media.ts, the same store a companion-chat
// video already uses; this only keeps the one record saying which media id
// belongs to which trip.

/** The trip's welcome video, or null if none uploaded yet. */
export async function getAdvisorWelcome(email: string, tripId: string): Promise<AdvisorWelcome | null> {
  const data = await getAccountData(email);
  return withTrips(data).trips.find((t) => t.id === tripId)?.advisorWelcome ?? null;
}

/** Save (or replace) the trip's welcome video. */
export async function saveAdvisorWelcome(email: string, tripId: string, welcome: AdvisorWelcome): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  if (!trips.some((t) => t.id === tripId)) return false;
  const next = trips.map((t) => (t.id === tripId ? { ...t, advisorWelcome: welcome, updatedAt: new Date().toISOString() } : t));
  return Boolean(await writeTrips(normalized, next, activeId));
}

/** Remove the trip's welcome video. */
export async function removeAdvisorWelcome(email: string, tripId: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  if (!trips.some((t) => t.id === tripId)) return false;
  const next = trips.map((t) => (t.id === tripId ? { ...t, advisorWelcome: undefined, updatedAt: new Date().toISOString() } : t));
  return Boolean(await writeTrips(normalized, next, activeId));
}

// ---- Live travel information ----------------------------------------------
//
// A flight's real status, checked on demand (no cron in this deployment —
// see lib/flight-status.ts) whenever somebody opens the app on a trip with a
// flight coming up soon, throttled so the same flight isn't re-queried every
// time the page loads.

function tripAlertId() {
  return randomBytes(6).toString("base64url");
}

/** Re-check status if the last real reading is older than this. */

/** Only bother checking a flight departing this soon — no use querying a flight six months out. */
const FLIGHT_CHECK_WINDOW_DAYS = 3;

/**
 * Check every upcoming flight on this trip that is due for a re-check, and
 * record whatever alerts come out of a meaningful change. Silent when
 * nothing needed checking (every flight was checked recently, or none is
 * departing soon) — no write happens in that case.
 */
export async function checkTripFlightStatus(email: string, tripId: string): Promise<TripAlert[]> {
  if (!hasAccountStorage()) return [];
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return [];

  const today = new Date().toISOString().slice(0, 10);
  const cutoff = new Date(Date.now() + FLIGHT_CHECK_WINDOW_DAYS * 86_400_000).toISOString().slice(0, 10);
  const candidates = trip.itinerary.flights.filter((f) => f.flightNo?.trim() && f.date && f.date >= today && f.date <= cutoff);
  if (candidates.length === 0) return [];

  // Only the flights actually re-read this run — merged onto the freshest copy
  // at write time, so a stale reading for a flight we did not check cannot
  // overwrite a newer one.
  const checkedStatuses: Record<string, FlightStatusSnapshot> = {};
  const newAlerts: TripAlert[] = [];
  let checkedAny = false;

  for (const flight of candidates) {
    const previous = trip.flightStatus?.[flight.id];
    if (previous && Date.now() - Date.parse(previous.checkedAt) < flightRecheckMs(flight.date, Date.now())) continue;
    const next = await checkFlightStatus(flight.id, flight.flightNo!.trim(), flight.date);
    if (!next) continue;
    checkedAny = true;
    const label = [flight.airline, flight.flightNo].filter(Boolean).join(" ") || `${flight.from} → ${flight.to}`;
    newAlerts.push(...alertsFromStatusChange(label, previous, next, tripAlertId));
    checkedStatuses[flight.id] = next;
  }
  if (!checkedAny) return [];

  // Re-read immediately before writing. The status lookups above are slow
  // network calls; a user edit (or another writer) can land on this account
  // during them, and writeTrips rewrites the whole account. Merging the new
  // statuses and alerts onto the freshest trip — not the stale snapshot read
  // before the network round-trips — keeps a concurrent itinerary edit from
  // being clobbered.
  const fresh = withTrips(await getAccountData(normalized));
  const target = fresh.trips.find((t) => t.id === tripId);
  if (!target) return [];
  const nextTrips = fresh.trips.map((t) =>
    t.id === tripId
      ? {
          ...t,
          flightStatus: { ...(t.flightStatus ?? {}), ...checkedStatuses },
          alerts: [...(t.alerts ?? []), ...newAlerts],
          updatedAt: new Date().toISOString(),
        }
      : t,
  );
  await writeTrips(normalized, nextTrips, fresh.activeId);

  // Told, not just recorded — a device subscribed to this trip (see
  // savePushSubscription) is pushed the moment there is something worth
  // knowing, rather than only finding out the next time the app happens to
  // be opened. Best-effort: nothing here is allowed to fail the check itself.
  if (newAlerts.length && target.pushSubscriptions?.length) {
    await notifySubscribers(normalized, tripId, newAlerts).catch((error) =>
      console.error("[account-store] push notify failed:", error),
    );
  }

  return newAlerts;
}

/**
 * Push one notification to every device subscribed to a trip, and forget the
 * endpoints the push service says are gone.
 *
 * BEST EFFORT, ALWAYS, AND NEVER THE RECORD. Every caller has already stored
 * whatever this announces — an alert on the trip, a message in the thread —
 * before it gets here. A notification is how somebody finds out today instead
 * of the next time they happen to open the app; it is not where the thing
 * lives. So this never throws into its caller and its result never decides
 * any bookkeeping: a client whose phone was off still has the message waiting
 * when they open their trip, and must never be marked as un-reminded because
 * a push service was down for ten seconds.
 *
 * Returns how many devices were actually reached, for logging.
 */
export async function pushToTripSubscribers(
  ownerEmail: string,
  tripId: string,
  payload: PushPayload,
): Promise<number> {
  try {
    const normalized = normalizeId(ownerEmail);
    const before = await getAccountData(normalized);
    const trip = withTrips(before).trips.find((t) => t.id === tripId);
    if (!trip?.pushSubscriptions?.length) return 0;

    const { sent, expired } = await sendPushToSubscriptions(trip.pushSubscriptions, {
      ...payload,
      ...(trip.shareId ? { url: `/i/${trip.shareId}/app` } : {}),
    });
    if (!expired.length) return sent;

    // Endpoints the push service itself says are gone — pruned in their own
    // write, read fresh, so a slow send never overwrites something saved
    // while it was in flight.
    const data = await getAccountData(normalized);
    const { trips, activeId } = withTrips(data);
    const current = trips.find((t) => t.id === tripId);
    if (!current?.pushSubscriptions?.length) return sent;
    const kept = current.pushSubscriptions.filter((s) => !expired.includes(s.endpoint));
    const nextTrips = trips.map((t) => (t.id === tripId ? { ...t, pushSubscriptions: kept } : t));
    await writeTrips(normalized, nextTrips, activeId);
    return sent;
  } catch (error) {
    console.error("[account-store] push notify failed:", error);
    return 0;
  }
}

/** One push, summarizing however many alerts a single check turned up. */
async function notifySubscribers(ownerEmail: string, tripId: string, alerts: TripAlert[]): Promise<void> {
  const payload =
    alerts.length === 1
      ? { title: alerts[0].title, body: alerts[0].note }
      : { title: `${alerts.length} changes on your trip`, body: alerts.map((a) => a.title).join(" · ") };
  await pushToTripSubscribers(ownerEmail, tripId, payload);
}

/** Every alert recorded on this trip so far, oldest first — read fresh after checkTripFlightStatus so a just-created alert is included. */
export async function getTripAlerts(email: string, tripId: string): Promise<TripAlert[]> {
  const data = await getAccountData(email);
  const trip = withTrips(data).trips.find((t) => t.id === tripId);
  return trip?.alerts ?? [];
}

/** Mark one alert as read — dismissed from the Changes screen, never deleted. */
export async function acknowledgeAlert(email: string, tripId: string, alertId: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return false;
  const nextTrips = trips.map((t) =>
    t.id === tripId
      ? { ...t, alerts: (t.alerts ?? []).map((a) => (a.id === alertId ? { ...a, acknowledged: true } : a)), updatedAt: new Date().toISOString() }
      : t,
  );
  return Boolean(await writeTrips(normalized, nextTrips, activeId));
}

/** The proposal's public link — created once, reused after. */
export async function ensureProposalShare(email: string, tripId: string): Promise<string | null> {
  if (!hasAccountStorage()) return null;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return null;
  if (trip.proposalShareId) {
    await writeJson(proposalShareKey(trip.proposalShareId), { ownerEmail: normalized, tripId, createdAt: new Date().toISOString() });
    return trip.proposalShareId;
  }
  const token = shareToken();
  const wrote = await writeJson(proposalShareKey(token), { ownerEmail: normalized, tripId, createdAt: new Date().toISOString() });
  if (!wrote) return null;
  const next = trips.map((t) => (t.id === tripId ? { ...t, proposalShareId: token, updatedAt: new Date().toISOString() } : t));
  const saved = await writeTrips(normalized, next, activeId);
  return saved ? token : null;
}

/** A proposal by its public token — marks it "viewed" the first time a client opens a "sent" one. */
export async function getSharedProposal(shareId: string, viewer?: string | null) {
  const rec = await readJson<{ ownerEmail: string; tripId: string }>(proposalShareKey(shareId));
  if (!rec) return null;
  const data = await getAccountData(rec.ownerEmail);
  const trip = withTrips(data).trips.find((t) => t.id === rec.tripId);
  if (!trip?.proposal) return null;
  let proposal = trip.proposal;
  const isOwner = Boolean(viewer) && normalizeId(viewer!) === normalizeId(rec.ownerEmail);
  if (proposal.status === "sent" && !isOwner) {
    proposal = { ...proposal, status: "viewed", viewedAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    await saveProposal(rec.ownerEmail, rec.tripId, proposal);
  }
  const record = await getAccountRecord(rec.ownerEmail);
  return { proposal, tripName: trip.client || trip.name, ownerName: record?.name, advisor: trip.advisor, advisorWelcome: trip.advisorWelcome };
}

export type ProposalClientAction =
  | { kind: "select"; optionId: string }
  | { kind: "approve" }
  | { kind: "request_changes"; text?: string }
  | { kind: "comment"; text: string };

/**
 * What a client may do to a proposal from its public link — never more.
 * Approving with nothing selected, or selecting an option that isn't on the
 * proposal, is refused rather than guessed at.
 */
export async function applyProposalClientAction(
  shareId: string,
  action: ProposalClientAction,
): Promise<{ proposal: Proposal; ownerEmail: string; tripName: string } | null> {
  const rec = await readJson<{ ownerEmail: string; tripId: string }>(proposalShareKey(shareId));
  if (!rec) return null;
  const data = await getAccountData(rec.ownerEmail);
  const trip = withTrips(data).trips.find((t) => t.id === rec.tripId);
  if (!trip?.proposal) return null;
  const now = new Date().toISOString();
  const current = trip.proposal;
  let next: Proposal;

  if (action.kind === "select") {
    if (!current.options.some((o) => o.id === action.optionId)) return null;
    next = { ...current, selectedOptionId: action.optionId };
  } else if (action.kind === "approve") {
    if (!current.selectedOptionId) return null;
    next = { ...current, status: "approved", respondedAt: now };
  } else if (action.kind === "request_changes") {
    const text = action.text?.trim().slice(0, 2000);
    next = {
      ...current,
      status: "changes_requested",
      respondedAt: now,
      comments: text ? [...current.comments, { from: "client" as const, text, at: now }] : current.comments,
    };
  } else {
    const text = action.text.trim().slice(0, 2000);
    if (!text) return null;
    next = { ...current, comments: [...current.comments, { from: "client" as const, text, at: now }] };
  }

  const ok = await saveProposal(rec.ownerEmail, rec.tripId, next);
  if (ok && action.kind === "approve") {
    await appendActivity(rec.ownerEmail, rec.tripId, "proposal_approved", "Client approved the proposal.");
  } else if (ok && action.kind === "request_changes") {
    await appendActivity(rec.ownerEmail, rec.tripId, "proposal_changes_requested", "Client asked for changes to the proposal.");
  }
  return ok ? { proposal: next, ownerEmail: rec.ownerEmail, tripName: trip.client || trip.name } : null;
}

/**
 * Turn the client's approved option into real itinerary rows — appended to
 * whatever the itinerary already holds, never replacing it. The proposal
 * itself stays on the trip afterward, marked confirmed, as the record of
 * what was actually offered and agreed to.
 */
export async function convertProposalToItinerary(email: string, tripId: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip?.proposal?.selectedOptionId) return false;
  const option = trip.proposal.options.find((o) => o.id === trip.proposal!.selectedOptionId);
  if (!option) return false;
  const itinerary = proposalOptionToItinerary(option, trip.itinerary);
  const now = new Date().toISOString();
  const next = trips.map((t) =>
    t.id === tripId
      ? { ...t, itinerary, proposal: { ...t.proposal!, status: "confirmed" as const, updatedAt: now }, updatedAt: now }
      : t,
  );
  return Boolean(await writeTrips(normalized, next, activeId));
}

// ---- Per-traveler access --------------------------------------------------
//
// A door into the trip app scoped to ONE traveler, for a family or group
// trip where each person is handed their own link rather than everyone
// sharing the one trip-wide link. Most trips never use this.

function travelerShareKey(shareId: string) {
  return `white-glove:traveler-share:${shareId}`;
}

type TravelerShareAction = "ensure" | "replace" | "revoke";

/** Update the traveler code and its reverse lookup in one Redis transaction. */
export async function changeTravelerShare(email: string, tripId: string, travelerId: string, action: TravelerShareAction) {
  if (!hasAccountStorage()) return null;
  const ownerEmail = normalizeId(email);
  const key = dataKey(ownerEmail);

  for (let attempt = 0; attempt < 4; attempt++) {
    const raw = (await redis<string>(`get/${encodeURIComponent(key)}`))?.result;
    if (!raw) return null;
    const data = JSON.parse(raw) as AccountData;
    const { trips, activeId } = withTrips(data);
    const trip = trips.find((t) => t.id === tripId);
    if (!trip?.itinerary.travelers?.some((person) => person.id === travelerId)) return null;
    const previous = trip.travelerShares?.[travelerId];
    if (action === "revoke" && !previous) return { shareId: null };

    const shareId = action === "revoke" ? null : (action === "ensure" && previous ? previous : shareToken());
    const groupCode = trip.shareId ?? (shareId ? shareToken() : undefined);
    const now = new Date().toISOString();
    const travelerShares = { ...trip.travelerShares };
    if (shareId) travelerShares[travelerId] = shareId;
    else delete travelerShares[travelerId];

    const walletCode = trip.travelerWalletKeys?.[travelerId] ?? previous ?? shareId;
    const revoked = Boolean(previous && previous !== shareId);
    const updated: SavedTrip = {
      ...trip,
      shareId: groupCode,
      travelerShares,
      travelerWalletKeys: walletCode ? { ...trip.travelerWalletKeys, [travelerId]: walletCode } : trip.travelerWalletKeys,
      itinerary: {
        ...trip.itinerary,
        travelers: trip.itinerary.travelers.map((person) => person.id === travelerId
          ? { ...person, hasOwnAccess: Boolean(shareId) } : person),
      },
      revokedShareIds: revoked ? [...new Set([previous!, ...(trip.revokedShareIds ?? [])])].slice(0, 10) : trip.revokedShareIds,
      updatedAt: now,
    };
    const next = accountWithTrips(data, trips.map((entry) => entry.id === tripId ? updated : entry), activeId);
    const result = await redis<number>([
      "EVAL",
      "if redis.call('GET',KEYS[1]) ~= ARGV[1] then return 0 end " +
      "redis.call('SET',KEYS[1],ARGV[2]) " +
      "if ARGV[3] ~= '' then redis.call('SET',KEYS[2],ARGV[3]) end " +
      "if ARGV[4] ~= '' then redis.call('SET',KEYS[3],ARGV[4]) end " +
      "if ARGV[5] == '1' then redis.call('DEL',KEYS[4]) end return 1",
      4, key, travelerShareKey(shareId ?? ""), shareKey(groupCode ?? ""), travelerShareKey(previous ?? ""),
      raw, JSON.stringify(next),
      shareId ? JSON.stringify({ ownerEmail, tripId, travelerId, createdAt: now }) : "",
      groupCode && !trip.shareId ? JSON.stringify({ ownerEmail, kind: "client", createdAt: now }) : "",
      revoked ? "1" : "0",
    ]);
    if (!result) return null;
    if (result.result === 1) {
      if (revoked) await markShareRevoked(previous!);
      return { shareId };
    }
  }
  return null;
}

/**
 * A traveler identity proven by a personal code (lib/traveler-identity.ts):
 * the owner, trip and traveler the code was issued for. Passing one to
 * getSharedTraveler is the code-holder's equivalent of signing in with the
 * invited email — the same traveler, the same full access.
 */
export type TravelerGrant = { ownerEmail: string; tripId: string; travelerId: string };

/**
 * Who a traveler-scoped link belongs to, and everything its own app page
 * needs: the trip's itinerary (attachments stripped — see
 * getSharedItineraryByShareId, the same rule applies to every client link,
 * traveler-scoped or not), and the names shown in the app's header.
 *
 * `internalChatKey` IS THE TRIP'S OWN WHOLE-TRIP SHARE TOKEN — a strictly
 * MORE powerful credential than the one this traveler actually holds, since
 * it opens /i/[shareId] unredacted for every unit on the trip. It exists here
 * ONLY so resolveCompanionShare (below) can find the one shared chat thread
 * every traveler and the advisor post into. NEVER send this field to a
 * browser or echo it in an API response — a page that did this once already
 * (app/t/[shareId]/app/page.tsx, fixed) handed a redacted viewer the key to
 * their own unredacted trip. Use resolveCompanionShare, not this field
 * directly, for anything chat-related.
 */
export async function getSharedTraveler(shareId: string, viewerEmail?: string | null, grant?: TravelerGrant | null) {
  const rec = await readJson<{ ownerEmail: string; tripId: string; travelerId: string; invitedEmail?: string; personal?: boolean }>(travelerShareKey(shareId));
  if (!rec) return null;
  const viewer = normalizeId(viewerEmail ?? "");
  const granted = Boolean(grant && grant.ownerEmail === rec.ownerEmail && grant.tripId === rec.tripId && grant.travelerId === rec.travelerId);
  if (!granted && (!viewer || (rec.invitedEmail && viewer !== rec.ownerEmail && viewer !== rec.invitedEmail))) return null;
  const [data, record] = await Promise.all([getAccountData(rec.ownerEmail), getAccountRecord(rec.ownerEmail)]);
  const trip = withTrips(data).trips.find((t) => t.id === rec.tripId);
  const traveler = trip?.itinerary.travelers?.find((p) => p.id === rec.travelerId);
  if (!trip || !traveler || trip.travelerShares?.[traveler.id] !== shareId) return null;
  if (!granted && rec.invitedEmail && normalizeId(traveler.email ?? "") !== rec.invitedEmail) return null;
  // Older traveler-specific links are not public credentials. A traveler with
  // a saved email can still view the legacy itinerary, but needs a personal
  // invitation to chat. A link with no email belongs only to the organizer.
  if (!granted && !rec.invitedEmail && viewer !== rec.ownerEmail && viewer !== normalizeId(traveler.email ?? "")) return null;
  // A personal invitation, a personal-code record, or a proven personal code
  // all mean the same thing: this traveler's own published view, own thread.
  const personal = Boolean(rec.invitedEmail || rec.personal || granted);
  return {
    ownerEmail: rec.ownerEmail,
    tripId: rec.tripId,
    traveler,
    walletKey: `traveler:${trip.travelerWalletKeys?.[traveler.id] ?? shareId}`,
    itinerary: personal
      ? travelerAttachments(trip.travelerPublication?.itinerary ?? trip.itinerary, traveler.id)
      : withoutAttachments(trip.itinerary),
    pictures: sharedTripPictures(redactForTraveler(personal ? trip.travelerPublication?.itinerary ?? trip.itinerary : trip.itinerary, traveler.id, { individual: true })),
    currentItinerary: trip.itinerary,
    publishedAt: trip.travelerPublication?.updatedAt,
    alerts: trip.travelerPublication?.alerts ?? [],
    internalChatKey: personal ? shareId : trip.shareId,
    privateInvite: personal,
    viaCode: granted && !(viewer && (viewer === rec.ownerEmail || viewer === rec.invitedEmail)),
    hasDetailsRequest: Object.values(trip.formTemplate?.collection?.assignments ?? {}).includes(traveler.id),
    ownerName: record?.name,
    advisor: trip.advisor?.trim() ?? "",
  };
}

/**
 * What any trip token points at — a trip-wide share (client or "self") or one
 * traveler's own door. Used by the traveler-identity layer to tie a personal
 * code or a bearer token to the trip a request names. Never returns the
 * whole-trip token for a traveler door.
 */
export async function resolveTripShare(shareId: string): Promise<{ ownerEmail: string; tripId: string; travelerId?: string } | null> {
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(shareId)) return null;
  const owner = await getShareOwnerEmail(shareId);
  if (owner) {
    const trip = withTrips(await getAccountData(owner)).trips.find((t) => t.shareId === shareId);
    return trip ? { ownerEmail: normalizeId(owner), tripId: trip.id } : null;
  }
  const rec = await readJson<{ ownerEmail: string; tripId: string; travelerId: string }>(travelerShareKey(shareId));
  if (!rec) return null;
  const trip = withTrips(await getAccountData(rec.ownerEmail)).trips.find((t) => t.id === rec.tripId);
  if (!trip || trip.travelerShares?.[rec.travelerId] !== shareId) return null;
  return { ownerEmail: normalizeId(rec.ownerEmail), tripId: rec.tripId, travelerId: rec.travelerId };
}

/** One trip of one owner, read for the identity layer (roster, names). */
export async function getTripForIdentity(ownerEmail: string, tripId: string): Promise<SavedTrip | null> {
  return withTrips(await getAccountData(ownerEmail)).trips.find((t) => t.id === tripId) ?? null;
}

/**
 * The traveler's own door for a personal-code holder: their existing
 * traveler token when they have one (private invite or legacy link), or a new
 * personal-code record. Written in one compare-and-set with the trip.
 */
export async function ensurePersonalTravelerShare(ownerEmail: string, tripId: string, travelerId: string): Promise<string | null> {
  if (!hasAccountStorage()) return null;
  const owner = normalizeId(ownerEmail);
  const key = dataKey(owner);
  for (let attempt = 0; attempt < 4; attempt++) {
    const raw = (await redis<string>(`get/${encodeURIComponent(key)}`))?.result;
    if (!raw) return null;
    const data = JSON.parse(raw) as AccountData;
    const { trips, activeId } = withTrips(data);
    const trip = trips.find((t) => t.id === tripId);
    if (!trip?.itinerary.travelers?.some((p) => p.id === travelerId)) return null;
    const existing = trip.travelerShares?.[travelerId];
    if (existing && await readJson(travelerShareKey(existing))) return existing;
    const token = shareToken();
    const now = new Date().toISOString();
    const updated: SavedTrip = {
      ...trip,
      travelerShares: { ...trip.travelerShares, [travelerId]: token },
      itinerary: { ...trip.itinerary, travelers: (trip.itinerary.travelers ?? []).map((p) => p.id === travelerId ? { ...p, hasOwnAccess: true } : p) },
      updatedAt: now,
    };
    const next = accountWithTrips(data, trips.map((t) => t.id === tripId ? updated : t), activeId);
    const result = await redis<number>([
      "EVAL", "if redis.call('GET',KEYS[1]) ~= ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]); redis.call('SET',KEYS[2],ARGV[3]); return 1",
      2, key, travelerShareKey(token), raw, JSON.stringify(next), JSON.stringify({ ownerEmail: owner, tripId, travelerId, personal: true, createdAt: now }),
    ]);
    if (!result) return null;
    if (result.result === 1) return token;
  }
  return null;
}

/** Rename one traveler on the trip itself — the one place a name lives. */
export async function renameTripTraveler(ownerEmail: string, tripId: string, travelerId: string, name: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!clean) return false;
  const owner = normalizeId(ownerEmail);
  const key = dataKey(owner);
  for (let attempt = 0; attempt < 4; attempt++) {
    const raw = (await redis<string>(`get/${encodeURIComponent(key)}`))?.result;
    if (!raw) return false;
    const data = JSON.parse(raw) as AccountData;
    const { trips, activeId } = withTrips(data);
    const trip = trips.find((t) => t.id === tripId);
    if (!trip?.itinerary.travelers?.some((p) => p.id === travelerId)) return false;
    const updated: SavedTrip = { ...trip, itinerary: { ...trip.itinerary, travelers: trip.itinerary.travelers.map((p) => p.id === travelerId ? { ...p, name: clean } : p) }, updatedAt: new Date().toISOString() };
    const next = accountWithTrips(data, trips.map((t) => t.id === tripId ? updated : t), activeId);
    const result = await redis<number>(["EVAL", "if redis.call('GET',KEYS[1]) ~= ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]); return 1", 1, key, raw, JSON.stringify(next)]);
    if (!result) return false;
    if (result.result === 1) return true;
  }
  return false;
}

/**
 * Resolve ANY token that opens the companion app's chat — a trip-wide
 * /i/[shareId] token, or a traveler-scoped /t/[shareId] one — to the trip's
 * owner and the ONE real chat key every side's messages are actually stored
 * under (always the trip's own whole-trip share token, so a family and the
 * advisor share one thread regardless of which door each person came in by).
 *
 * THE RETURNED chatKey IS SERVER-SIDE ONLY. It is what lib/companion-chat-store.ts
 * is keyed by internally; it must never be echoed back in a response or
 * handed to a browser as a value it can act on — the caller already has
 * `shareId`, its own, less-powerful token, for anything the client needs to
 * keep using.
 */
export async function resolveCompanionShare(shareId: string, viewerEmail?: string | null): Promise<{ ownerEmail: string; chatKey: string; privateInvite?: boolean } | null> {
  const ownerEmail = await getShareOwnerEmail(shareId);
  if (ownerEmail) {
    // A code somebody made for their own phone has no second person on it, so
    // it resolves to no thread at all. THIS is the block: every messaging
    // route goes through here, so refusing once closes the chat route, the
    // report route and anything added later, rather than each of them
    // remembering to ask. The app is told the same thing by being handed no
    // chat at all — see app/i/[shareId]/app/page.tsx.
    if ((await getShareKind(shareId)) === "self") return null;
    return { ownerEmail, chatKey: shareId };
  }
  const traveler = await getSharedTraveler(shareId, viewerEmail);
  if (traveler?.internalChatKey) return { ownerEmail: traveler.ownerEmail, chatKey: traveler.internalChatKey, privateInvite: traveler.privateInvite };
  return null;
}

function travelerInviteInboxKey(email: string) {
  return `white-glove:traveler-invites:${email}`;
}

async function rememberTravelerInvite(email: string, shareId: string): Promise<boolean> {
  // Two organizers inviting the same person at once must not lose an entry.
  // Keep the existing JSON index, append atomically, and page it on read.
  const result = await redis<number>([
    "EVAL",
    "local raw=redis.call('GET',KEYS[1]); local tokens=raw and cjson.decode(raw) or {}; " +
    "for _,token in ipairs(tokens) do if token==ARGV[1] then return 1 end end; " +
    "table.insert(tokens,1,ARGV[1]); redis.call('SET',KEYS[1],cjson.encode(tokens)); return 1",
    1, travelerInviteInboxKey(email), shareId,
  ]);
  return result?.result === 1;
}

/**
 * Every trip whose group chat this account could have written in: the trips
 * it planned, and the trips it was personally invited to by email. For
 * POST /api/account/delete-data, which removes the account's messages there.
 */
export async function accountChatTrips(email: string, max = 100): Promise<{ ownerEmail: string; tripId: string }[]> {
  const normalized = normalizeId(email);
  const out = new Map<string, { ownerEmail: string; tripId: string }>();
  const { trips } = withTrips(await getAccountData(normalized));
  for (const trip of trips) out.set(`${normalized}\n${trip.id}`, { ownerEmail: normalized, tripId: trip.id });
  const tokens = await readJson<string[]>(travelerInviteInboxKey(normalized)) ?? [];
  for (const token of tokens.slice(0, max)) {
    const record = await readJson<{ ownerEmail?: string; tripId?: string }>(travelerShareKey(token)).catch(() => null);
    if (record?.ownerEmail && record.tripId) out.set(`${record.ownerEmail}\n${record.tripId}`, { ownerEmail: record.ownerEmail, tripId: record.tripId });
  }
  return [...out.values()].slice(0, max);
}

export async function listTravelerInvites(email: string, page = 0): Promise<{ invites: { shareId: string; title: string }[]; hasMore: boolean }> {
  const tokens = await readJson<string[]>(travelerInviteInboxKey(normalizeId(email))) ?? [];
  const offset = Math.max(0, Math.floor(page)) * 10;
  const invites = await Promise.all(tokens.slice(offset, offset + 10).map(async (shareId) => {
    const trip = await getSharedTraveler(shareId, email);
    return trip?.privateInvite ? { shareId, title: trip.itinerary.title } : null;
  }));
  return { invites: invites.filter((invite) => invite !== null), hasMore: offset + 10 < tokens.length };
}

/** Save exactly one personal code even when the organizer opens two devices. */
async function ensurePrivateTravelerShare(email: string, tripId: string, travelerId: string): Promise<string | null> {
  const owner = normalizeId(email);
  const key = dataKey(owner);
  for (let attempt = 0; attempt < 4; attempt++) {
    const raw = (await redis<string>(`get/${encodeURIComponent(key)}`))?.result;
    if (!raw) return null;
    const data = JSON.parse(raw) as AccountData;
    const { trips, activeId } = withTrips(data);
    const trip = trips.find(t => t.id === tripId);
    const traveler = trip?.itinerary.travelers?.find(t => t.id === travelerId);
    if (!trip || !traveler || !trip.itinerary.startDate || !trip.itinerary.endDate) return null;
    const invited = normalizeIdentity(traveler.email ?? "");
    if (invited?.kind !== "email" || invited.value === owner ||
      (trip.itinerary.travelers ?? []).some(t => t.id !== travelerId && normalizeId(t.email ?? "") === invited.value)) return null;
    const previous = trip.travelerShares?.[travelerId];
    const record = previous ? await readJson<{ ownerEmail?: string; tripId?: string; travelerId?: string; invitedEmail?: string }>(travelerShareKey(previous)) : null;
    if (previous && record?.ownerEmail === owner && record.tripId === tripId && record.travelerId === travelerId && record.invitedEmail === invited.value) {
      const [indexed, scheduled] = await Promise.all([rememberTravelerInvite(invited.value, previous), queueTravelerReminder(owner, tripId, trip.travelerPublication?.itinerary ?? trip.itinerary)]);
      return indexed && scheduled ? previous : null;
    }
    const token = shareToken();
    const now = new Date().toISOString();
    const updated: SavedTrip = {
      ...trip,
      itinerary: { ...trip.itinerary, travelers: (trip.itinerary.travelers ?? []).map(p => p.id === travelerId ? {...p, hasOwnAccess:true} : p) },
      travelerShares: { ...trip.travelerShares, [travelerId]: token },
      travelerPublication: trip.travelerPublication ?? { itinerary: trip.itinerary, updatedAt: now },
      updatedAt: now,
    };
    const dataNext = accountWithTrips(data, trips.map(t => t.id === tripId ? updated : t), activeId);
    const committed = await redis<number>([
      "EVAL", "if redis.call('GET',KEYS[1]) ~= ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]); redis.call('SET',KEYS[2],ARGV[3]); return 1",
      2, key, travelerShareKey(token), raw, JSON.stringify(dataNext), JSON.stringify({ownerEmail:owner,tripId,travelerId,invitedEmail:invited.value,createdAt:now}),
    ]);
    if (!committed) return null;
    if (committed.result !== 1) continue;
    const [indexed, scheduled] = await Promise.all([rememberTravelerInvite(invited.value, token), queueTravelerReminder(owner, tripId, updated.travelerPublication!.itinerary)]);
    return indexed && scheduled ? token : null;
  }
  return null;
}

/** One traveler's own link — created once, reused after. */
export async function ensureTravelerShare(email: string, tripId: string, travelerId: string, privateInvite = false): Promise<string | null> {
  if (!hasAccountStorage()) return null;
  if (privateInvite) return ensurePrivateTravelerShare(email, tripId, travelerId);
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  const traveler = trip?.itinerary.travelers?.find((p) => p.id === travelerId);
  if (!trip || !traveler) return null;

  const existing = trip.travelerShares?.[travelerId];
  const record = existing ? await readJson<{ invitedEmail?: string }>(travelerShareKey(existing)) : null;
  if (existing && record && !record.invitedEmail) {
    await writeJson(travelerShareKey(existing), { ownerEmail: normalized, tripId, travelerId, createdAt: new Date().toISOString() });
    await ensureTripShare(normalized, tripId);
    return existing;
  }
  const token = shareToken();
  const wrote = await writeJson(travelerShareKey(token), { ownerEmail: normalized, tripId, travelerId, createdAt: new Date().toISOString() });
  if (!wrote) return null;
  const nextTravelers = (trip.itinerary.travelers ?? []).map((p) => (p.id === travelerId ? { ...p, hasOwnAccess: true } : p));
  const next = trips.map((t) => t.id === tripId ? { ...t, itinerary: { ...t.itinerary, travelers: nextTravelers }, travelerShares: { ...t.travelerShares, [travelerId]: token }, updatedAt: new Date().toISOString() } : t);
  const saved = await writeTrips(normalized, next, activeId);
  if (!saved) return null;
  await ensureTripShare(normalized, tripId);
  return token;
}

const TRAVELER_REMINDERS_KEY = "white-glove:traveler-reminders";

async function queueTravelerReminder(owner: string, tripId: string, itinerary: Itinerary) {
  const start = DateTime.fromISO(itinerary.startDate, { zone: tripTimeZone(itinerary) });
  if (!start.isValid) return false;
  const scheduled = start.minus({ days: 3 }).set({ hour: 9 }).toMillis();
  const member = encodeURIComponent(JSON.stringify([owner, tripId]));
  return Boolean(await redis(`zadd/${TRAVELER_REMINDERS_KEY}/${scheduled}/${member}`));
}

export async function runTravelerDepartureReminders(now = new Date()): Promise<number> {
  // A small batch on the existing scheduler keeps each invocation bounded.
  const due = await redis<string[]>(`zrangebyscore/${TRAVELER_REMINDERS_KEY}/-inf/${now.getTime()}/LIMIT/0/3`);
  let sent = 0;
  for (const member of due?.result ?? []) {
    const [owner, tripId] = JSON.parse(member) as [string, string];
    const outcome = await sendTravelerDepartureReminder(owner, tripId, now);
    if (outcome === "retry") continue;
    await redis(`zrem/${TRAVELER_REMINDERS_KEY}/${encodeURIComponent(member)}`);
    if (outcome === "sent") sent += 1;
  }
  return sent;
}

export async function publishTravelerItinerary(email: string, tripId: string): Promise<boolean> {
  const owner = normalizeId(email);
  const { trips, activeId } = withTrips(await getAccountData(owner));
  const trip = trips.find((item) => item.id === tripId);
  if (!trip?.itinerary.startDate || !trip.itinerary.endDate || !trip.travelerPublication) return false;
  const previous = trip.travelerPublication.itinerary;
  if (previous.updatedAt === trip.itinerary.updatedAt) return queueTravelerReminder(owner, tripId, trip.itinerary);

  const now = new Date().toISOString();
  const change = summarizeItineraryChange(previous, trip.itinerary);
  const publication = trip.travelerPublication;
  const alerts = change ? coalesceItineraryChange(publication.alerts ?? [], change, now, tripAlertId).slice(-50) : publication.alerts;
  const updated = { ...trip, travelerPublication: { ...publication, itinerary: trip.itinerary, updatedAt: now, alerts } };
  const saved = await writeTrips(owner, trips.map((item) => item.id === tripId ? updated : item), activeId);
  if (!saved) return false;
  const reminderQueued = await queueTravelerReminder(owner, tripId, trip.itinerary);
  if (change && trip.shareId) await queueTripUpdatePush(owner, tripId, trip.shareId, trip.name, change);
  if (change) {
    await Promise.allSettled(Object.values(trip.travelerShares ?? {}).map(async (token) => {
      const subscriptions = await readInvitePushSubscriptions(token, owner);
      if (subscriptions.length) await sendPushToSubscriptions(subscriptions, {
        title: "Trip itinerary updated",
        body: "Open White Glove to see what changed.",
        url: `/t/${encodeURIComponent(token)}/app?screen=alerts`,
      });
    }));
  }
  return reminderQueued;
}

async function sendTravelerDepartureReminder(email: string, tripId: string, now: Date): Promise<"sent" | "skip" | "retry"> {
  const owner = normalizeId(email);
  const { trips, activeId } = withTrips(await getAccountData(owner));
  const trip = trips.find((item) => item.id === tripId);
  const publication = trip?.travelerPublication;
  if (!trip || !publication) return "skip";
  const startDate = publication.itinerary.startDate;
  if (publication.departureReminderDate === startDate) return "skip";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: tripTimeZone(publication.itinerary), year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const daysLeft = (Date.parse(startDate) - Date.parse(today)) / 86_400_000;
  if (daysLeft < 0 || daysLeft > 3) return "skip";
  if (!await tryAcquireLease(`departure:${tripId}:${startDate}`, 30 * 60_000)) return "retry";
  const tokens = Object.values(trip.travelerShares ?? {});
  if (tokens.length === 0) return "skip";
  const alert: TripAlert = {
    id: `departure-${startDate}`,
    kind: "departure_reminder",
    title: daysLeft === 0 ? "Your trip starts today" : `Your trip starts in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}`,
    note: "Review your itinerary and save the documents you’ll need before you leave.",
    createdAt: now.toISOString(),
    acknowledged: false,
  };
  const updated = { ...trip, travelerPublication: { ...publication, departureReminderDate: startDate, alerts: [...(publication.alerts ?? []), alert].slice(-50) } };
  if (!await writeTrips(owner, trips.map((item) => item.id === tripId ? updated : item), activeId)) return "retry";
  await Promise.allSettled(tokens.map(async (token) => {
    const subscriptions = await readInvitePushSubscriptions(token, owner);
    if (subscriptions.length) await sendPushToSubscriptions(subscriptions, {
      title: "Trip reminder",
      body: "Open White Glove to get ready for your trip.",
      url: `/t/${encodeURIComponent(token)}/app?screen=alerts`,
    });
  }));
  return "sent";
}

export async function revokeTravelerShare(email: string, tripId: string, travelerId: string): Promise<boolean> {
  const owner = normalizeId(email);
  const { trips, activeId } = withTrips(await getAccountData(owner));
  const trip = trips.find((item) => item.id === tripId);
  if (!trip) return false;
  const shares = { ...trip.travelerShares };
  const token = shares[travelerId];
  if (!token) return true;
  if (!await deleteKey(travelerShareKey(token))) return false;
  delete shares[travelerId];
  const itinerary = {
    ...trip.itinerary,
    travelers: trip.itinerary.travelers?.map((person) => person.id === travelerId ? { ...person, hasOwnAccess: false } : person),
  };
  const saved = await writeTrips(owner, trips.map((item) => item.id === tripId ? { ...item, itinerary, travelerShares: shares } : item), activeId);
  if (!saved) return false;
  await markShareRevoked(token);
  await deleteKey(invitePushKey(token));
  return true;
}

// ---- Push notifications ----------------------------------------------------
//
// Kept per trip, not per account — a client has no account, only the link
// they were sent, and either kind of link (the whole-trip one or a single
// traveler's own) resolves to the same trip's subscriptions, because a
// flight delay is news to everyone on the trip alike.

/** Either shape of client link, resolved down to the one trip it opens. */
async function resolveShareToTrip(shareId: string): Promise<{ ownerEmail: string; tripId: string } | null> {
  const ownerEmail = await getShareOwnerEmail(shareId);
  if (ownerEmail) {
    const trip = withTrips(await getAccountData(ownerEmail)).trips.find((t) => t.shareId === shareId);
    if (trip) return { ownerEmail, tripId: trip.id };
  }
  const traveler = await getSharedTraveler(shareId);
  if (traveler) return { ownerEmail: traveler.ownerEmail, tripId: traveler.tripId };
  return null;
}

const MAX_PUSH_SUBSCRIPTIONS = 12;

function invitePushKey(shareId: string) {
  return `white-glove:traveler-invite-push:${shareId}`;
}

export async function readInvitePushSubscriptions(shareId: string, organizerEmail: string): Promise<PushSubscriptionRecord[]> {
  const invite = await getSharedTraveler(shareId, organizerEmail);
  if (!invite?.privateInvite || invite.ownerEmail !== normalizeId(organizerEmail)) return [];
  return await readJson<PushSubscriptionRecord[]>(invitePushKey(shareId)) ?? [];
}

export async function notifyFamilyChat(owner: string, tripId: string, sender: string, channel = "general") {
  const trip = withTrips(await getAccountData(owner)).trips.find((item) => item.id === tripId);
  if (!trip) return;
  const tokens = Object.entries(trip.travelerShares ?? {}).flatMap(([id, token]) => {
    const email = normalizeId(trip.itinerary.travelers?.find((person) => person.id === id)?.email ?? "");
    return email && email !== sender ? [{ token, email }] : [];
  });
  if (tokens.length === 0) return;
  const keys = tokens.flatMap(({ token }) => [travelerShareKey(token), invitePushKey(token)]).map(encodeURIComponent);
  const records = (await redis<(string | null)[]>(`mget/${keys.join("/")}`))?.result ?? [];
  const deliveries = tokens.flatMap(({ token, email }, index) => {
    const share = records[index * 2];
    const subscriptions = records[index * 2 + 1];
    if (!share || !subscriptions || JSON.parse(share).invitedEmail !== email) return [];
    return [{ token, subscriptions: JSON.parse(subscriptions) as PushSubscriptionRecord[] }];
  });
  const seen = new Set<string>();
  for (const { token, subscriptions } of deliveries) {
    const devices = subscriptions.filter(({ endpoint }) => {
      if (seen.has(endpoint)) return false;
      seen.add(endpoint);
      return true;
    });
    if (devices.length) await sendPushToSubscriptions(devices, {
      title: "New family trip message",
      body: "Open White Glove to read your trip chat.",
      url: `/t/${encodeURIComponent(token)}/app?screen=messages${channel === "general" ? "" : `&channel=${encodeURIComponent(channel)}`}`,
      channel,
    });
  }
}

/**
 * The wallet key the website uses for this traveler's own wallet (getSharedTraveler's walletKey), for the app,
 * so both open the same files. Only ever computed for the traveler the request proved to be.
 */
export async function travelerWalletKey(grant: TravelerGrant): Promise<string | null> {
  const trip = withTrips(await getAccountData(grant.ownerEmail)).trips.find((item) => item.id === grant.tripId);
  const door = trip?.travelerWalletKeys?.[grant.travelerId] ?? trip?.travelerShares?.[grant.travelerId];
  return door ? `traveler:${door}` : null;
}

export async function hasInvitePushSubscription(shareId: string, viewerEmail: string, endpoint: string): Promise<boolean> {
  const invite = await getSharedTraveler(shareId, viewerEmail);
  if (!invite?.privateInvite || invite.ownerEmail === normalizeId(viewerEmail)) return false;
  const subscriptions = await readJson<PushSubscriptionRecord[]>(invitePushKey(shareId)) ?? [];
  return subscriptions.some((record) => record.endpoint === endpoint);
}

/** A device asking to be told about this trip's alerts — added from inside the app itself, never on anyone's behalf. */
export async function savePushSubscription(shareId: string, subscription: PushSubscriptionRecord, viewerEmail?: string | null): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const invite = await getSharedTraveler(shareId, viewerEmail);
  if (invite?.privateInvite) {
    if (normalizeId(viewerEmail ?? "") === invite.ownerEmail) return false;
    const key = invitePushKey(shareId);
    const existing = await readJson<PushSubscriptionRecord[]>(key) ?? [];
    return writeJson(key, [...existing.filter((record) => record.endpoint !== subscription.endpoint), subscription].slice(-MAX_PUSH_SUBSCRIPTIONS));
  }
  const resolved = await resolveShareToTrip(shareId);
  if (!resolved) return false;
  const data = await getAccountData(resolved.ownerEmail);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === resolved.tripId);
  if (!trip) return false;
  const existing = (trip.pushSubscriptions ?? []).filter((s) => s.endpoint !== subscription.endpoint);
  // A phone re-subscribing (a fresh key after clearing site data) replaces
  // its old entry rather than piling up a duplicate under the same endpoint.
  const next = [...existing, subscription].slice(-MAX_PUSH_SUBSCRIPTIONS);
  const nextTrips = trips.map((t) => (t.id === resolved.tripId ? { ...t, pushSubscriptions: next, updatedAt: new Date().toISOString() } : t));
  return Boolean(await writeTrips(resolved.ownerEmail, nextTrips, activeId));
}

/** Turning notifications back off on one device. */
export async function removePushSubscription(shareId: string, endpoint: string, viewerEmail?: string | null): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const invite = await getSharedTraveler(shareId, viewerEmail);
  if (invite?.privateInvite) {
    if (normalizeId(viewerEmail ?? "") === invite.ownerEmail) return false;
    const key = invitePushKey(shareId);
    const existing = await readJson<PushSubscriptionRecord[]>(key) ?? [];
    return writeJson(key, existing.filter((record) => record.endpoint !== endpoint));
  }
  const resolved = await resolveShareToTrip(shareId);
  if (!resolved) return false;
  const data = await getAccountData(resolved.ownerEmail);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === resolved.tripId);
  if (!trip?.pushSubscriptions?.length) return true; // nothing to remove is not a failure
  const next = trip.pushSubscriptions.filter((s) => s.endpoint !== endpoint);
  const nextTrips = trips.map((t) => (t.id === resolved.tripId ? { ...t, pushSubscriptions: next, updatedAt: new Date().toISOString() } : t));
  return Boolean(await writeTrips(resolved.ownerEmail, nextTrips, activeId));
}

// ---- The account owner's own devices --------------------------------------
//
// The two blocks above are a CLIENT's phone, on a trip they reached by a
// link. This is the person whose account it is, and their own trip's
// readiness alerts — the Shabbos clash, the loose ends before departure that
// /command-center shows anyone who opens it. Kept on the account, so a device
// turned on once covers every trip they will ever plan.

/** A traveller's own device asking to be told about their own trips. Signed in, always — see app/api/account/push/route.ts. */
export async function saveAccountPushSubscription(email: string, subscription: PushSubscriptionRecord): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const existing = (data.pushSubscriptions ?? []).filter((s) => s.endpoint !== subscription.endpoint);
  const next: AccountData = {
    ...data,
    // Same rule as a client's: a phone re-subscribing after clearing its site
    // data replaces its old entry rather than piling up under one endpoint.
    pushSubscriptions: [...existing, subscription].slice(-MAX_PUSH_SUBSCRIPTIONS),
    updatedAt: new Date().toISOString(),
  };
  return await writeJson(dataKey(normalized), next);
}

/** Turning them back off on one device. Nothing to remove is not a failure. */
export async function removeAccountPushSubscription(email: string, endpoint: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  if (!data.pushSubscriptions?.length) return true;
  const next: AccountData = {
    ...data,
    pushSubscriptions: data.pushSubscriptions.filter((s) => s.endpoint !== endpoint),
    updatedAt: new Date().toISOString(),
  };
  return await writeJson(dataKey(normalized), next);
}

/**
 * Push to the account owner's own devices, and forget the endpoints the push
 * service says are gone.
 *
 * The same best-effort contract as pushToTripSubscribers: the caller has
 * already recorded whatever this announces, this never throws into it, and
 * its result never decides any bookkeeping.
 */
export async function pushToAccountSubscribers(email: string, payload: PushPayload): Promise<number> {
  try {
    const normalized = normalizeId(email);
    const data = await getAccountData(normalized);
    if (!data.pushSubscriptions?.length) return 0;

    const { sent, expired } = await sendPushToSubscriptions(data.pushSubscriptions, payload);
    if (!expired.length) return sent;

    const fresh = await getAccountData(normalized);
    if (!fresh.pushSubscriptions?.length) return sent;
    const next: AccountData = {
      ...fresh,
      pushSubscriptions: fresh.pushSubscriptions.filter((s) => !expired.includes(s.endpoint)),
      updatedAt: new Date().toISOString(),
    };
    await writeJson(dataKey(normalized), next);
    return sent;
  } catch (error) {
    console.error("[account-store] account push failed:", error);
    return 0;
  }
}

/**
 * Remember that these readiness alerts have gone to the owner's phone.
 *
 * Keys come from lib/trip-alerts.ts and are deliberately stable across days,
 * so "the Shabbos clash you already know about" does not arrive again every
 * morning. Recorded per trip rather than per account: two trips can hold the
 * same key ("leaving-soon") and mean different things.
 */
export async function markAlertsPushed(email: string, tripId: string, keys: readonly string[], day: string): Promise<boolean> {
  if (!hasAccountStorage() || !keys.length) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return false;
  const pushed = { ...(trip.alertsPushed ?? {}) };
  for (const key of keys) pushed[key] = day;
  const nextTrips = trips.map((t) => (t.id === tripId ? { ...t, alertsPushed: pushed } : t));
  return Boolean(await writeTrips(normalized, nextTrips, activeId));
}

// ---- Client forms ---------------------------------------------------------
//
// The template (which fields, which are required) lives on the trip; the
// answers do too, but are NEVER handed back by getSharedForm — that route
// answers a fresh respondent with the template alone. Reading answers back
// is a separate, planner-only, authenticated call (getFormResponses).

function formShareKey(shareId: string) {
  return `white-glove:form-share:${shareId}`;
}
function formResponseId() {
  return randomBytes(6).toString("base64url");
}

export async function getFormTemplate(email: string, tripId: string): Promise<ClientFormTemplate | null> {
  const data = await getAccountData(email);
  const trip = withTrips(data).trips.find((t) => t.id === tripId);
  return trip?.formTemplate ?? null;
}

export async function saveFormTemplate(email: string, tripId: string, template: ClientFormTemplate): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  if (!trips.some((t) => t.id === tripId)) return false;
  const stamped: ClientFormTemplate = { ...template, updatedAt: new Date().toISOString() };
  const next = trips.map((t) => (t.id === tripId ? { ...t, formTemplate: stamped, updatedAt: new Date().toISOString() } : t));
  return Boolean(await writeTrips(normalized, next, activeId));
}

/** New group requests reuse the existing form template, with assignment by roster ID. */
export async function configureTravelerDetails(owner:string, tripId:string, mode:"individual"|"household", representativeId?:string) {
  const data=await getAccountData(owner);
  const trip=withTrips(data).trips.find(t=>t.id===tripId);
  if(!trip || trip.formTemplate && !trip.formTemplate.collection && trip.formTemplate.fields.length) return null;
  const traveling=travelersOf(trip.itinerary);
  const people=participantsOf(trip.itinerary);
  const representative=people.find(p=>p.id===representativeId);
  if(!traveling.length || mode==="household" && (!representative || !representative.email)) return null;
  const assignments:Record<string,string>={};
  for(const p of traveling) {
    if(mode==="individual") { if(p.email) assignments[p.id]=p.id; }
    else if(representative && (travelerUnitKey(p)===travelerUnitKey(representative))) assignments[p.id]=representative.id;
  }
  if(!Object.keys(assignments).length) return null;
  const template:ClientFormTemplate={fields:TRAVELER_DETAILS_FIELDS,updatedAt:new Date().toISOString(),collection:{mode,representativeId,assignments:mode==="individual"?assignments:{...trip.formTemplate?.collection?.assignments,...assignments}}};
  if(!await saveFormTemplate(owner,tripId,template)) return null;
  return template;
}
function detailsKey(){
  const secret=process.env.WHITE_GLOVE_SESSION_SECRET?.trim();
  if(!secret) throw new Error("Private details storage is unavailable");
  return createHash("sha256").update("wg-traveler-details-v1:"+secret).digest();
}
function sealDetails(answers:Record<string,string>,scope:string){
  const iv=randomBytes(12), cipher=createCipheriv("aes-256-gcm",detailsKey(),iv);
  cipher.setAAD(Buffer.from(scope));
  const bytes=Buffer.concat([cipher.update(JSON.stringify(answers),"utf8"),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString("base64url");
}
function openDetails(value:string,scope:string):Record<string,string>{
  const bytes=Buffer.from(value,"base64url"), cipher=createDecipheriv("aes-256-gcm",detailsKey(),bytes.subarray(0,12));
  cipher.setAAD(Buffer.from(scope));cipher.setAuthTag(bytes.subarray(12,28));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString("utf8"));
}
export async function getTravelerDetailsProgress(owner:string,tripId:string){
  const data=await getAccountData(owner);const trip=withTrips(data).trips.find(t=>t.id===tripId);
  if(!trip)return null;
  return {template:trip.formTemplate?.collection ? trip.formTemplate:null,progress:detailsProgress(participantsOf(trip.itinerary),trip.formResponses??[]),legacyForm:Boolean(trip.formTemplate && !trip.formTemplate.collection && trip.formTemplate.fields.length)};
}
export async function getAssignedTravelerDetails(code:string,email:string,grant?:TravelerGrant|null){
  const invite=await getSharedTraveler(code,email,grant);
  const owned=email?await getOwnedTripChatAccess(code,email):null;
  // A proven personal code is the traveler, exactly like their invited email.
  const byCode=Boolean(grant&&invite&&grant.travelerId===invite.traveler.id);
  if(!owned && (!invite?.privateInvite || (!byCode && normalizeId(invite.traveler.email??"")!==normalizeId(email)))) return null;
  const access=owned??invite!;
  const data=await getAccountData(access.ownerEmail);const trip=withTrips(data).trips.find(t=>t.id===access.tripId);
  const template=trip?.formTemplate;
  if(!trip||!template?.collection)return null;
  const representative=owned ? participantsOf(trip.itinerary).find(p=>normalizeId(p.email??"")===normalizeId(email))?.id : invite?.traveler.id;
  if(!representative)return null;
  const respondent=participantsOf(trip.itinerary).find(p=>p.id===representative);
  if(!respondent)return null;
  const people=travelersOf(trip.itinerary).filter(p=>template.collection!.assignments[p.id]===representative && (p.id===representative || travelerUnitKey(p)===travelerUnitKey(respondent)));
  if(!people.length)return null;
  const drafts:Record<string,Record<string,string>>={};
  for(const p of people){const row=(trip.formResponses??[]).find(r=>r.travelerId===p.id&&r.respondentId===representative);if(row?.sealedAnswers) drafts[p.id]=openDetails(row.sealedAnswers,`${access.ownerEmail}:${trip.id}:${p.id}`);}
  return {template:{fields:template.fields,note:template.note,updatedAt:template.updatedAt},tripName:trip.name,people:people.map(p=>({id:p.id,name:p.name})),progress:detailsProgress(people,trip.formResponses??[]),drafts,representative,ownerEmail:access.ownerEmail,tripId:trip.id,byCode:!owned&&byCode};
}
export async function saveAssignedTravelerDetails(code:string,email:string,answers:Record<string,Record<string,string>>,complete:boolean,grant?:TravelerGrant|null){
  const assigned=await getAssignedTravelerDetails(code,email,grant);
  if(!assigned)return false;
  const key=dataKey(assigned.ownerEmail);
  for(let attempt=0;attempt<4;attempt++){
    const raw=(await redis<string>(`get/${encodeURIComponent(key)}`))?.result;
    if(!raw)return false;
    const data=JSON.parse(raw) as AccountData;const {trips,activeId}=withTrips(data);
    const trip=trips.find(t=>t.id===assigned.tripId);
    if(!trip?.formTemplate?.collection || trip.formTemplate.updatedAt!==assigned.template.updatedAt)return false;
    const respondent=participantsOf(trip.itinerary).find(p=>p.id===assigned.representative&&(assigned.byCode||normalizeId(p.email??"")===normalizeId(email)));
    if(!respondent)return false;
    if(assigned.people.some(p=>!travelersOf(trip.itinerary).some(t=>t.id===p.id&&(t.id===respondent.id||travelerUnitKey(t)===travelerUnitKey(respondent)))||trip.formTemplate!.collection!.assignments[p.id]!==assigned.representative))return false;
    if(trip.shareId!==code && trip.travelerShares?.[assigned.representative]!==code)return false;
    const rows:ClientFormResponse[]=[];
    for(const person of assigned.people){
      const input=answers[person.id];
      if(!input){if(complete)return false;continue;}
      const clean:Record<string,string>={};
      for(const field of assigned.template.fields){const v=input[field.id];if(typeof v==="string"&&v.trim())clean[field.id]=v.trim().slice(0,500);}
      if(complete&&missingRequiredFields(assigned.template,clean).length)return false;
      rows.push({id:formResponseId(),travelerId:person.id,respondentId:assigned.representative,respondentName:person.name,answers:{},sealedAnswers:sealDetails(clean,`${assigned.ownerEmail}:${trip.id}:${person.id}`),completed:missingRequiredFields(assigned.template,clean).length===0,submittedAt:new Date().toISOString()});
    }
    const ids=new Set(rows.map(r=>r.travelerId));
    const updated={...trip,formResponses:[...(trip.formResponses??[]).filter(r=>!ids.has(r.travelerId)),...rows]};
    const next=accountWithTrips(data,trips.map(t=>t.id===trip.id?updated:t),activeId);
    const result=await redis<number>(["EVAL","if redis.call('GET',KEYS[1])~=ARGV[1] then return 0 end redis.call('SET',KEYS[1],ARGV[2]); return 1",1,key,raw,JSON.stringify(next)]);
    if(result?.result===1)return true;
  }
  return false;
}
export async function deleteCollectedDetails(owner:string,tripId:string,travelerId:string){
  const data=await getAccountData(owner);const {trips,activeId}=withTrips(data);
  if(!trips.some(t=>t.id===tripId))return false;
  return Boolean(await writeTrips(owner,trips.map(t=>t.id===tripId?{...t,formResponses:(t.formResponses??[]).filter(r=>r.travelerId!==travelerId)}:t),activeId));
}

/** The form's public link — created once, reused after. */
export async function ensureFormShare(email: string, tripId: string): Promise<string | null> {
  if (!hasAccountStorage()) return null;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return null;
  if (trip.formShareId) {
    await writeJson(formShareKey(trip.formShareId), { ownerEmail: normalized, tripId, createdAt: new Date().toISOString() });
    return trip.formShareId;
  }
  const token = shareToken();
  const wrote = await writeJson(formShareKey(token), { ownerEmail: normalized, tripId, createdAt: new Date().toISOString() });
  if (!wrote) return null;
  const next = trips.map((t) => (t.id === tripId ? { ...t, formShareId: token, updatedAt: new Date().toISOString() } : t));
  const saved = await writeTrips(normalized, next, activeId);
  return saved ? token : null;
}

/** What a fresh respondent needs — the template and who it's for, never
 *  any answer anybody else already gave. */
export async function getSharedForm(shareId: string) {
  const rec = await readJson<{ ownerEmail: string; tripId: string }>(formShareKey(shareId));
  if (!rec) return null;
  const data = await getAccountData(rec.ownerEmail);
  const trip = withTrips(data).trips.find((t) => t.id === rec.tripId);
  if (!trip?.formTemplate || trip.formTemplate.collection) return null;
  return { template: trip.formTemplate, tripName: trip.client || trip.name, advisor: trip.advisor };
}

/** Add one response — the only thing a client's link may ever do here. */
export async function submitFormResponse(shareId: string, respondentName: string, answers: Record<string, string>): Promise<boolean> {
  const rec = await readJson<{ ownerEmail: string; tripId: string }>(formShareKey(shareId));
  if (!rec) return false;
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(rec.ownerEmail);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === rec.tripId);
  if (!trip?.formTemplate || trip.formTemplate.collection) return false;
  const name = respondentName.trim().slice(0, 120);
  if (!name) return false;
  // Only what the template actually asked for — a caller cannot smuggle an
  // extra field onto the record just by including it in the request.
  const cleanAnswers: Record<string, string> = {};
  for (const field of trip.formTemplate.fields) {
    const value = answers[field.id];
    if (typeof value === "string" && value.trim()) cleanAnswers[field.id] = value.trim().slice(0, 500);
  }
  const response: ClientFormResponse = { id: formResponseId(), respondentName: name, answers: cleanAnswers, submittedAt: new Date().toISOString() };
  const nextResponses = [...(trip.formResponses ?? []), response];
  const activity = withActivity(trip.activity ?? [], activityEntry("form_submitted", `${name} filled out the pre-trip form.`));
  const next = trips.map((t) =>
    t.id === rec.tripId ? { ...t, formResponses: nextResponses, activity, updatedAt: new Date().toISOString() } : t,
  );
  return Boolean(await writeTrips(normalized, next, activeId));
}

/** The planner's own read of what's come back — never reachable any other way. */
export async function getFormResponses(email: string, tripId: string): Promise<ClientFormResponse[]> {
  const data = await getAccountData(email);
  const trip = withTrips(data).trips.find((t) => t.id === tripId);
  return (trip?.formResponses ?? []).map(r=>r.sealedAnswers && r.travelerId ? {...r,sealedAnswers:undefined,answers:openDetails(r.sealedAnswers,`${normalizeId(email)}:${tripId}:${r.travelerId}`)} : r);
}

// ---- Itinerary sharing ------------------------------------------------

function shareKey(shareId: string) {
  return `white-glove:itinerary-share:${shareId}`;
}
function sharedWithKey(email: string) {
  return `white-glove:shared-with:${normalizeId(email)}`;
}
function shareToken() {
  return randomBytes(9).toString("base64url"); // ~12 url-safe chars
}

/**
 * Patch the account record, mirroring share changes onto the open trip.
 *
 * Sharing is written in the legacy fields, and the trips array is written from
 * those same fields when a trip is opened. Without this mirror the next switch
 * would hand the open trip's share link back to whatever it used to be.
 */
async function patchAccountData(email: string, patch: Partial<AccountData>) {
  const normalized = normalizeId(email);
  const current = await getAccountData(normalized);
  const next: AccountData = { ...current, ...patch, updatedAt: new Date().toISOString() };
  const touchesShare = "itineraryShareId" in patch || "itineraryCollaborators" in patch;
  if (touchesShare) {
    const { trips, activeId } = withTrips(current);
    next.trips = trips.map((t) =>
      t.id === activeId
        ? {
            ...t,
            shareId: "itineraryShareId" in patch ? patch.itineraryShareId : t.shareId,
            collaborators: "itineraryCollaborators" in patch ? (patch.itineraryCollaborators ?? []) : t.collaborators,
            updatedAt: new Date().toISOString(),
          }
        : t,
    );
    next.activeTripId = activeId;
  }
  const ok = await writeJson(dataKey(normalized), next);
  return ok ? next : null;
}

/** Current share state for the owner's trip, with everyone's role. */
export async function getItineraryShareState(email: string) {
  const data = await getAccountData(email);
  return { shareId: data.itineraryShareId, collaborators: readCollaborators(data.itineraryCollaborators) };
}

/**
 * Who this person is on somebody else's trip, and what they may do.
 *
 * The one function the server asks before it changes a shared trip. It reads
 * the owner's own record every time rather than trusting anything the browser
 * sent, because the browser is where somebody would lie about being an editor.
 */
export async function tripAccessFor(ownerEmail: string, asker: string | null) {
  const owner = normalizeId(ownerEmail);
  const collaborators = readCollaborators((await getAccountData(owner)).itineraryCollaborators);
  const who = asker ? normalizeId(asker) : null;
  const at = { owner, asker: who, collaborators };
  return {
    role: who && who === owner ? ("owner" as const) : roleOf(who, collaborators),
    canView: may("view", at),
    canComment: may("comment", at),
    canEdit: may("edit", at),
  };
}

/** Existing collaboration permissions, resolved to the actual trip rather than the owner's active trip. */
export async function tripAccessByCode(code:string,asker:string){
  const personal=await getSharedTraveler(code,asker);
  if(personal?.privateInvite && personal.traveler.participantRole==="co-organizer" && normalizeId(personal.traveler.email??"")===normalizeId(asker)){
    return {owner:personal.ownerEmail,tripId:personal.tripId,itinerary:personal.currentItinerary,personal:true,access:{role:"editor" as const,canView:true,canComment:true,canEdit:true}};
  }
  const shared=await getSharedItineraryByShareId(code,asker);
  if(!shared?.tripId)return null;
  const data=await getAccountData(shared.ownerEmail);const trip=withTrips(data).trips.find(t=>t.id===shared.tripId&&t.shareId===code);
  if(!trip)return null;
  const collaborators=readCollaborators(trip.collaborators);const at={owner:shared.ownerEmail,asker:normalizeId(asker),collaborators};
  if(!may("view",at))return null;
  return {owner:shared.ownerEmail,tripId:trip.id,itinerary:trip.itinerary,personal:false,access:{role:at.owner===at.asker?"owner" as const:roleOf(at.asker,collaborators),canView:true,canComment:may("comment",at),canEdit:may("edit",at)}};
}

/** Ensure a public share token exists for this account's trip; returns it. */
export async function ensureItineraryShare(email: string): Promise<string | null> {
  if (!hasAccountStorage()) return null;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  if (data.itineraryShareId) {
    // Make sure the reverse lookup exists (self-heal).
    await writeJson(shareKey(data.itineraryShareId), { ownerEmail: normalized, createdAt: new Date().toISOString() });
    return data.itineraryShareId;
  }
  const token = shareToken();
  const wrote = await writeJson(shareKey(token), { ownerEmail: normalized, createdAt: new Date().toISOString() });
  if (!wrote) return null;
  await patchAccountData(normalized, { itineraryShareId: token });
  return token;
}

/** Stop sharing: remove the public link and every collaborator's access. */
export async function stopItineraryShare(email: string) {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  if (data.itineraryShareId) await deleteKey(shareKey(data.itineraryShareId));
  for (const collaborator of readCollaborators(data.itineraryCollaborators)) {
    await removeFromSharedWith(collaborator.person, normalized);
  }
  await patchAccountData(normalized, { itineraryShareId: undefined, itineraryCollaborators: [] });
  return true;
}

/**
 * WHO IS ON THE OTHER END OF A CODE.
 *
 * "client" — the code an adviser sends to the person taking the trip. Two
 * people, so there is a conversation, and the app shows Messages.
 *
 * "self" — the code somebody makes for their own trip, on their own phone.
 * One person. There is nobody to message, so the app shows no Messages tab
 * and resolveCompanionShare refuses the token outright, which closes the chat
 * and report routes to it server-side rather than hiding a tab.
 *
 * This is a fact about the CODE, not about the plan behind it. An Advisor Pro
 * carrying her own family's trip gets the same silence as a Trip Pass holder,
 * because in both cases the thread would be addressed to the reader.
 */
export type ShareKind = "client" | "self";

function isShareKind(value: unknown): value is ShareKind {
  return value === "client" || value === "self";
}

export async function getShareOwnerEmail(shareId: string): Promise<string | null> {
  const rec = await readJson<{ ownerEmail: string }>(shareKey(shareId));
  return rec?.ownerEmail ?? null;
}

/** Owner's personal chat entry. The share token must still belong to this exact trip. */
export async function getOwnedTripChatAccess(shareId: string, viewerEmail: string) {
  const ownerEmail = await getShareOwnerEmail(shareId);
  if (!ownerEmail || ownerEmail !== normalizeId(viewerEmail)) return null;
  const trip = withTrips(await getAccountData(ownerEmail)).trips.find(t => t.shareId === shareId);
  return trip ? { ownerEmail, tripId: trip.id } : null;
}

/**
 * What kind of code this is. A record written before kinds existed has none,
 * and reads as "client" — every code that exists today was made by an adviser
 * to send to somebody, so the default has to keep their threads open.
 */
export async function getShareKind(shareId: string): Promise<ShareKind | null> {
  const rec = await readJson<{ ownerEmail?: unknown; kind?: unknown }>(shareKey(shareId));
  if (!rec?.ownerEmail) return null;
  return isShareKind(rec.kind) ? rec.kind : "client";
}

/**
 * Read a shared trip by its public token (read-only view).
 *
 * PER TRIP, not per account. The link resolves to the ONE trip that carries
 * this token — so a client sent their own link sees their own itinerary and
 * never another of the agency's trips, whichever trip happens to be open in the
 * planner. A token from before trips had their own share links has no trip that
 * matches, and falls back to the open trip, which is exactly the one it was.
 */
export async function getSharedItineraryByShareId(shareId: string, viewerEmail?: string | null) {
  const share = await readJson<{ ownerEmail: string; kind?: ShareKind }>(shareKey(shareId));
  const ownerEmail = share?.ownerEmail;
  if (!ownerEmail || (share.kind === "self" && normalizeId(viewerEmail ?? "") !== ownerEmail)) return null;
  const [data, record] = await Promise.all([getAccountData(ownerEmail), getAccountRecord(ownerEmail)]);
  const trip = withTrips(data).trips.find((t) => t.shareId === shareId);
  if (share.kind === "self" && !trip) return null;
  const itinerary = trip?.itinerary ?? data.itinerary; // legacy: the account-level share is the open trip
  if (!itinerary) return null;
  // Who the trip was planned for, and by whom — the two names the client reads
  // to know the itinerary is theirs.
  const client = trip?.client?.trim() ?? "";
  const advisor = trip?.advisor?.trim() ?? "";
  // Boarding passes and tickets leave the account only where the adviser has
  // said so, file by file (see lib/attachments.ts). Anything not shared is
  // gone from what the client is handed rather than present and refused: a
  // reference left behind would tell them a document exists and is being
  // withheld, which is a worse answer than silence.
  return {
    itinerary: travelerAttachments(normalizeId(viewerEmail??"")===ownerEmail?itinerary:redactForTraveler(itinerary,"",{individual:true})),
    ownerName: record?.name,
    ownerEmail,
    client,
    advisor,
    tripId: trip?.id,
  };
}

/* ---- per-trip sharing: one link, locked to one itinerary ---------------- */

/** The share token on a specific trip, if it has one. */
export async function getTripShareState(email: string, tripId: string): Promise<{ shareId: string | null }> {
  const data = await getAccountData(email);
  const trip = withTrips(data).trips.find((t) => t.id === tripId);
  return { shareId: trip?.shareId ?? null };
}

/**
 * Ensure a public token on ONE trip (not the open one), and return it.
 *
 * The token is written onto the trip itself and into the reverse lookup that
 * maps it back to this owner. Reusing an existing token self-heals the lookup,
 * the same way the account-level share does.
 */
export async function ensureTripShare(email: string, tripId: string, kind: ShareKind = "client"): Promise<string | null> {
  if (!hasAccountStorage()) return null;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return null;
  if (trip.shareId) {
    // Self-healing rewrite. The kind is NOT overwritten from the argument
    // here: a code already sent to a client stays a client code even if this
    // is later called for the owner's own phone, because downgrading it would
    // silently close a conversation that is already running.
    const existing = await readJson<{ kind?: unknown }>(shareKey(trip.shareId));
    await writeJson(shareKey(trip.shareId), {
      ownerEmail: normalized,
      kind: isShareKind(existing?.kind) ? existing.kind : "client",
      createdAt: new Date().toISOString(),
    });
    return trip.shareId;
  }
  const token = shareToken();
  const wrote = await writeJson(shareKey(token), { ownerEmail: normalized, kind, createdAt: new Date().toISOString() });
  if (!wrote) return null;
  const next = trips.map((t) => (t.id === tripId ? { ...t, shareId: token, updatedAt: new Date().toISOString() } : t));
  const saved = await writeTrips(normalized, next, activeId);
  return saved ? token : null;
}

/** Stop sharing ONE trip: drop its token and everyone it was shared with. */
export async function stopTripShare(email: string, tripId: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return false;
  // Marked revoked BEFORE the link is deleted: after the delete there is no
  // token left to look up, and the open history has to survive the link it
  // belongs to (see readShareOpens).
  if (trip.shareId) {
    await markShareRevoked(trip.shareId);
    await deleteKey(shareKey(trip.shareId));
  }
  // A traveller's own door is stopped with the trip-wide one — each is a
  // separate link with its own status, so each gets its own tombstone.
  for (const token of Object.values(trip.travelerShares ?? {})) {
    if (token) {
      await deleteKey(travelerShareKey(token));
      await deleteKey(invitePushKey(token));
      await markShareRevoked(token);
    }
  }
  for (const collaborator of readCollaborators(trip.collaborators)) {
    await removeFromSharedWith(collaborator.person, normalized);
  }
  // Push subscriptions go with it too — a device that opted in while the
  // link was live has no business still getting trip-change notifications
  // once the advisor has revoked that link. Left in place, notifySubscribers
  // (called whenever a flight-status check finds something new) would keep
  // sending to it regardless: it reads pushSubscriptions off the trip, not
  // the share token, and never itself checks whether shareId is still set.
  // The stopped tokens are remembered so the advisor can still see what
  // happened on them. Capped: this is a short history, not a log.
  const stopped = [trip.shareId, ...Object.values(trip.travelerShares ?? {})].filter(Boolean) as string[];
  const remembered = [...stopped, ...(trip.revokedShareIds ?? [])].filter((v, i, all) => all.indexOf(v) === i).slice(0, 10);
  const next = trips.map((t) =>
    t.id === tripId
      ? {
          ...t,
          shareId: undefined,
          travelerShares: {},
          travelerWalletKeys: { ...trip.travelerShares, ...trip.travelerWalletKeys },
          revokedShareIds: remembered,
          collaborators: [],
          pushSubscriptions: [],
          updatedAt: new Date().toISOString(),
        }
      : t,
  );
  return Boolean(await writeTrips(normalized, next, activeId));
}

async function upsertSharedWith(collaboratorEmail: string, entry: SharedTrip) {
  const key = sharedWithKey(collaboratorEmail);
  const list = (await readJson<SharedTrip[]>(key)) ?? [];
  const next = [entry, ...list.filter((e) => normalizeId(e.ownerEmail) !== normalizeId(entry.ownerEmail))].slice(0, 50);
  await writeJson(key, next);
}
async function removeFromSharedWith(collaboratorEmail: string, ownerEmail: string) {
  const key = sharedWithKey(collaboratorEmail);
  const list = (await readJson<SharedTrip[]>(key)) ?? [];
  const next = list.filter((e) => normalizeId(e.ownerEmail) !== normalizeId(ownerEmail));
  await writeJson(key, next);
}

/**
 * Add a person to the owner's trip, by whatever they sign in with.
 *
 * A phone number is allowed, because somebody who signed up with one has no
 * email to be added by. Only an email gets the "somebody shared a trip with
 * you" message, though — a share link is not worth a text message, and the
 * trip is waiting for them either way when they next sign in.
 */
export async function addItineraryCollaborator(ownerEmail: string, collaboratorEmail: string, role: TripRole = "viewer") {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const owner = normalizeId(ownerEmail);
  const identity = normalizeIdentity(collaboratorEmail ?? "");
  if (!identity) return { ok: false as const, error: "Enter an email address or a phone number." };
  const person = identity.value;
  if (person === owner) return { ok: false as const, error: "That's your own account." };
  const shareId = await ensureItineraryShare(owner);
  if (!shareId) return { ok: false as const, error: "Could not create the share link." };
  const data = await getAccountData(owner);
  const current = readCollaborators(data.itineraryCollaborators);
  // Sharing with somebody already on it CHANGES their role rather than adding
  // them twice — which is also how the owner demotes an editor back to a
  // viewer, so taking access away needs no separate door.
  const collaborators = current.some((c) => c.person === person)
    ? current.map((c) => (c.person === person ? { ...c, role } : c))
    : [...current, { person, role, addedAt: new Date().toISOString() }].slice(0, 50);
  await patchAccountData(owner, { itineraryCollaborators: collaborators });
  const [record] = await Promise.all([getAccountRecord(owner)]);
  await upsertSharedWith(person, { ownerEmail: owner, ownerName: record?.name, title: data.itinerary?.title || "Shared trip", shareId });
  return { ok: true as const, shareId, collaborators };
}

export async function removeItineraryCollaborator(ownerEmail: string, collaboratorEmail: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const owner = normalizeId(ownerEmail);
  const person = normalizeId(collaboratorEmail);
  const data = await getAccountData(owner);
  const collaborators = readCollaborators(data.itineraryCollaborators).filter((c) => c.person !== person);
  await patchAccountData(owner, { itineraryCollaborators: collaborators });
  await removeFromSharedWith(person, owner);
  return { ok: true as const, collaborators };
}

/** Trips other people have shared with this person (still-valid ones only). */
export async function listSharedWithMe(email: string): Promise<SharedTrip[]> {
  const list = (await readJson<SharedTrip[]>(sharedWithKey(email))) ?? [];
  const valid = await Promise.all(
    list.map(async (e): Promise<SharedTrip | null> => {
      const owner = await getShareOwnerEmail(e.shareId);
      if (!owner || normalizeId(owner) !== normalizeId(e.ownerEmail)) return null;
      const data = await getAccountData(owner);
      // Confirm the person is still a collaborator (owner may have removed
      // them) and carry what they may do, so the list can say so before it is
      // opened rather than after Save has failed.
      const role = roleOf(normalizeId(email), readCollaborators(data.itineraryCollaborators));
      if (!role) return null;
      return { ...e, title: data.itinerary?.title || e.title, role };
    }),
  );
  return valid.filter((e): e is SharedTrip => e !== null);
}

export async function toggleAccountPlace(email: string, collection: "route" | "favorites", place: SavedPlace) {
  const current = await getAccountData(email);
  const items = current[collection] ?? [];
  const exists = items.some((item) => item.id === place.id);
  const next = exists ? items.filter((item) => item.id !== place.id) : [...items, place];
  return saveAccountCollection(email, collection, next);
}

/** The header's summary of an account, from a record and data already read. */
export function summarizeAccount(email: string, record: AccountRecord, data: { route: unknown[]; favorites: unknown[] }): AccountSummary {
  return {
    email,
    name: record.name,
    phone: record.phone,
    routeCount: data.route.length,
    favoriteCount: data.favorites.length,
    createdAt: record.createdAt,
    verifiedAt: record.verifiedAt,
    avatarMediaId: record.avatarMediaId,
  };
}

export async function getCurrentAccountSummary(cookieValue?: string): Promise<AccountSummary | null> {
  const email = readSessionEmail(cookieValue);
  if (!email) return null;
  const [record, data] = await Promise.all([getAccountRecord(email), getAccountData(email)]);
  if (!record) return null;
  return summarizeAccount(email, record, data);
}

async function deleteKey(key: string) {
  const response = await redis(`del/${encodeURIComponent(key)}`);
  return Boolean(response);
}

export async function updateAccountProfile(email: string, updates: { name?: string; phone?: string }) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record) return { ok: false as const, error: "Account not found." };
  const next: AccountRecord = {
    ...record,
    name: updates.name !== undefined ? updates.name.trim() || undefined : record.name,
    phone: updates.phone !== undefined ? updates.phone.trim() || undefined : record.phone,
  };
  const saved = await writeJson(accountKey(normalized), next);
  if (!saved) return { ok: false as const, error: "Could not save your changes." };
  return { ok: true as const };
}

/**
 * Set or clear the account's profile picture.
 *
 * Only the media id is stored here — the image itself lives in the media store
 * (lib/media.ts) and is served by the public /api/media route, the same way
 * every other uploaded file on the site is. Clearing passes null; the replaced
 * image stays behind in the store, unguessable and referenced by nothing,
 * because the media store deliberately has no delete and a dangling id is
 * harmless.
 */
export async function setAccountAvatar(email: string, mediaId: string | null) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record) return { ok: false as const, error: "Account not found." };
  const next: AccountRecord = { ...record, avatarMediaId: mediaId ?? undefined };
  const saved = await writeJson(accountKey(normalized), next);
  if (!saved) return { ok: false as const, error: "Could not save the picture." };
  return { ok: true as const };
}

// Move the account (and its saved data) to a new identifier — an email address
// or a phone number. It is the record key, so changing it re-keys both records
// and removes the old ones.
export async function changeAccountEmail(currentEmail: string, newEmail: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const from = normalizeId(currentEmail);
  const identity = normalizeIdentity(newEmail ?? "");
  if (!identity) return { ok: false as const, error: "Enter an email address or a phone number." };
  const to = identity.value;
  if (to === from) return { ok: true as const, email: from };
  if (await getAccountRecord(to)) {
    return {
      ok: false as const,
      error: identity.kind === "phone" ? "An account already exists for that number." : "An account already exists for that email.",
    };
  }
  const record = await getAccountRecord(from);
  if (!record) return { ok: false as const, error: "Account not found." };
  const data = await getAccountData(from);
  const moved = await writeJson(accountKey(to), {
    ...record,
    email: to,
    identityKind: identity.kind,
    phone: identity.kind === "phone" ? to : record.phone,
  });
  if (!moved) return { ok: false as const, error: "Could not update your sign-in details." };
  await writeJson(dataKey(to), data);
  await deleteKey(accountKey(from));
  await deleteKey(dataKey(from));
  return { ok: true as const, email: to };
}

export async function deleteAccount(email: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const normalized = normalizeId(email);
  await deleteKey(accountKey(normalized));
  await deleteKey(dataKey(normalized));
  return { ok: true as const };
}

/* ---- staff — a Business account's own team ------------------------------
 *
 * See data/team.ts for the model this stores, and lib/account-limits.ts for
 * staffSeats, the number this checks against. A pending invite is its own
 * short-lived key (the same shape as travelerShareKey and proposalShareKey
 * above), holding just enough to know who invited whom; accepting it writes
 * the real, lasting link onto both accounts' own records and forgets the key.
 */

function teamInviteKey(token: string) {
  return `white-glove:team-invite:${token}`;
}

function teamInviteToken() {
  return randomBytes(9).toString("base64url");
}

/** Every staff login linked to this Business account, invited or active. */
export async function listTeamMembers(ownerEmail: string): Promise<TeamMember[]> {
  const record = await getAccountRecord(normalizeId(ownerEmail));
  return readTeam(record?.team);
}

/**
 * Invite a staff login. Refused when the plan's seats are already spoken
 * for (data/team.ts's inviteProblem, checked against lib/account-limits.ts's
 * staffSeats) — an invited seat counts the same as an active one, since the
 * owner has already committed it to somebody the moment it is sent.
 *
 * Returns the token for the join link (app/team/join/[token]) — the caller's
 * job to build the actual link and get it to the person invited; this module
 * sends no mail.
 */
export async function inviteTeamMember(ownerEmail: string, memberIdentifier: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const owner = normalizeId(ownerEmail);
  const member = normalizeId(memberIdentifier);
  const record = await getAccountRecord(owner);
  if (!record) return { ok: false as const, error: "Could not find your account." };
  // An account already linked elsewhere — its own team, or somebody else's —
  // is not a login this invite may be sent to; accepting would either make
  // it a business owning a business, or move a seat out from under whoever
  // already invited it.
  if (record.team && record.teamOwnerEmail) return { ok: false as const, error: "Your own account cannot be a staff login." };
  const memberRecord = await getAccountRecord(member);
  if (memberRecord?.teamOwnerEmail && normalizeId(memberRecord.teamOwnerEmail) !== owner) {
    return { ok: false as const, error: "That account is already staff on another business." };
  }

  const plan = await getPlan(owner);
  const overrides = await getLimitOverrides();
  const limits = limitsFor(plan, overrides);
  const team = readTeam(record.team);
  const problem = inviteProblem({ email: member, ownerEmail: owner, existingTeam: team, seats: limits.staffSeats });
  if (problem) return { ok: false as const, error: problem };

  const token = teamInviteToken();
  const now = new Date().toISOString();
  const wrote = await writeJson(teamInviteKey(token), { ownerEmail: owner, memberEmail: member, createdAt: now });
  if (!wrote) return { ok: false as const, error: "Could not create the invite." };
  const nextTeam: TeamMember[] = [...team, { email: member, status: "invited", invitedAt: now, inviteToken: token }];
  const saved = await writeJson(accountKey(owner), { ...record, team: nextTeam });
  if (!saved) return { ok: false as const, error: "Could not save the invite." };
  return { ok: true as const, token };
}

/** Who a pending invite is for, or null once it has expired or been used. */
export async function getTeamInvite(token: string) {
  return readJson<{ ownerEmail: string; memberEmail: string; createdAt: string }>(teamInviteKey(token));
}

/**
 * Accept an invite — the SIGNED-IN account's own identity, never the token's
 * memberEmail, becomes the login that gets linked. The invite named who it
 * was sent to only so the owner's roster reads as something other than a
 * blank token; anybody holding the link may accept it as themselves, the
 * same as any other invite link on the site (a client form, a proposal).
 *
 * Refused for the owner's own identity (a business cannot be staff on
 * itself) and for an identity already linked elsewhere.
 */
export async function acceptTeamInvite(token: string, accepterEmail: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const invite = await getTeamInvite(token);
  if (!invite) return { ok: false as const, error: "That invite is no longer active." };
  const owner = normalizeId(invite.ownerEmail);
  const accepter = normalizeId(accepterEmail);
  if (accepter === owner) return { ok: false as const, error: "You cannot join your own business as staff." };

  const [ownerRecord, accepterRecord] = await Promise.all([getAccountRecord(owner), getAccountRecord(accepter)]);
  if (!ownerRecord) return { ok: false as const, error: "That business account no longer exists." };
  if (!accepterRecord) return { ok: false as const, error: "Could not find your account." };
  if (accepterRecord.teamOwnerEmail && normalizeId(accepterRecord.teamOwnerEmail) !== owner) {
    return { ok: false as const, error: "Your account is already staff on another business." };
  }
  if (accepterRecord.team && accepterRecord.team.length > 0) {
    return { ok: false as const, error: "A business account cannot also be a staff login." };
  }

  const now = new Date().toISOString();
  const team = readTeam(ownerRecord.team);
  // Invited under a different identifier (a phone, say, normalized
  // differently than the login they actually accept with) still fills the
  // same open seat rather than opening a second one — matched by whichever
  // entry is still pending, since a token is single-use either way.
  const nextTeam: TeamMember[] = team.some((m) => m.email === accepter)
    ? team.map((m) => (m.email === accepter ? { ...m, status: "active" as const, joinedAt: now, inviteToken: undefined } : m))
    : [...team.filter((m) => m.status !== "invited" || m.email !== invite.memberEmail), { email: accepter, status: "active" as const, invitedAt: invite.createdAt, joinedAt: now }];

  const ownerSaved = await writeJson(accountKey(owner), { ...ownerRecord, team: nextTeam });
  const accepterSaved = await writeJson(accountKey(accepter), { ...accepterRecord, teamOwnerEmail: owner });
  await deleteKey(teamInviteKey(token));
  if (!ownerSaved || !accepterSaved) return { ok: false as const, error: "Could not finish joining." };
  return { ok: true as const, ownerEmail: owner };
}

/**
 * Remove a staff login — their own account and sign-in are untouched; only
 * the link to this business is cut. They keep whatever they built while they
 * had it: nothing here deletes trips, since the trips were never theirs to
 * begin with — they were always the business's, seen through a second door.
 */
export async function removeTeamMember(ownerEmail: string, memberEmail: string) {
  if (!hasAccountStorage()) return { ok: false as const, error: "Connect the private database first." };
  const owner = normalizeId(ownerEmail);
  const member = normalizeId(memberEmail);
  const ownerRecord = await getAccountRecord(owner);
  if (!ownerRecord) return { ok: false as const, error: "Could not find your account." };
  const team = readTeam(ownerRecord.team);
  const entry = team.find((m) => m.email === member);
  if (!entry) return { ok: false as const, error: "That person is not on your team." };
  // A withdrawn invite has to kill the join link itself, not just the
  // roster row — otherwise anyone still holding /team/join/<token> could
  // accept it later and land a staff seat the owner thought they'd
  // cancelled. An active member's own token was already deleted the moment
  // they accepted (acceptTeamInvite), so this only ever fires for one still
  // pending.
  //
  // FAILS CLOSED, AND THE ORDER IS THE WHOLE POINT. The roster row is the
  // only place that token is written down, so dropping the row after a
  // failed delete would strand a live join link with nothing left to revoke
  // it by. If the key will not go, nothing else moves and the owner can try
  // again — a member who is still listed is recoverable; an unrevokable
  // invite is not.
  if (entry.status === "invited" && entry.inviteToken) {
    const revoked = await deleteKey(teamInviteKey(entry.inviteToken));
    if (!revoked) {
      return { ok: false as const, error: "Could not withdraw their invite just now. Try again in a moment." };
    }
  }

  const ownerSaved = await writeJson(accountKey(owner), { ...ownerRecord, team: team.filter((m) => m.email !== member) });
  const memberRecord = await getAccountRecord(member);
  const memberSaved = memberRecord
    ? await writeJson(accountKey(member), { ...memberRecord, teamOwnerEmail: undefined })
    : true;
  if (!ownerSaved || !memberSaved) return { ok: false as const, error: "Could not finish removing them." };
  return { ok: true as const };
}

/**
 * Whose business a signed-in login actually works against — the one seam
 * everything about running the business (trips, the pipeline, the library,
 * payments, proposals, the client inbox) should read instead of the signed-in
 * identity directly. An identity with no teamOwnerEmail is its own business,
 * same as every account before staff logins existed.
 *
 * THE OWNER'S ROSTER IS THE AUTHORITY, NOT THE MEMBER'S OWN FIELD. An earlier
 * version of this trusted teamOwnerEmail alone, on the reasoning that
 * removeTeamMember clears it in the same write that drops the roster row.
 * That reasoning was wrong: accept and remove each issue TWO independent
 * writes, so a half-failure (or a raced accept of one token by two logins)
 * can leave a login carrying teamOwnerEmail that the owner's roster does not
 * list — a staff grant over trips, payments, clients and commissions that the
 * team screen cannot revoke, because removeTeamMember refuses somebody who is
 * not on the roster.
 *
 * So the field is only a POINTER, and the owner's own roster is what decides.
 * Fails closed: a login the owner does not actively list resolves to itself,
 * which is exactly the access it had before it ever joined.
 */
export async function resolveBusinessOwner(email: string): Promise<string> {
  const normalized = normalizeId(email);
  const record = await getAccountRecord(normalized);
  if (!record?.teamOwnerEmail) return normalized;
  const owner = normalizeId(record.teamOwnerEmail);
  if (owner === normalized) return normalized;
  const ownerRecord = await getAccountRecord(owner);
  const listedActive = readTeam(ownerRecord?.team).some((m) => m.email === normalized && m.status === "active");
  return listedActive ? owner : normalized;
}

/**
 * Whether this login is its own business rather than staff on somebody
 * else's — the check for the few things only an owner may do (managing the
 * team, and setting up where the money lands; see the Stripe Connect note in
 * app/api/account/payments/route.ts). Reads the same authority
 * resolveBusinessOwner does, so a login the owner no longer lists is its own
 * business again and passes this, which is correct: it is answering for
 * itself, not for anybody else.
 */
export async function isOwnBusiness(email: string): Promise<boolean> {
  return (await resolveBusinessOwner(email)) === normalizeId(email);
}

export async function getCurrentAccountData(cookieValue?: string) {
  const email = readSessionEmail(cookieValue);
  if (!email) return null;
  const [record, data] = await Promise.all([getAccountRecord(email), getAccountData(email)]);
  if (!record) return null;
  return { email, record, data };
}

/* ---- the assistant's conversation --------------------------------------- */

/**
 * Kept beside the account rather than inside its data blob.
 *
 * The account record is read on nearly every request that touches a signed-in
 * traveler; a conversation is read by one panel on demand. Its own key keeps
 * the chat out of that hot path entirely, and means clearing it is one
 * deletion rather than a rewrite of everything else about them.
 */
function assistantKey(email: string) {
  return `white-glove:assistant-chat:${normalizeId(email)}`;
}

export async function getAssistantConversation(email: string): Promise<unknown> {
  if (!hasAccountStorage()) return null;
  return (await readJson<unknown>(assistantKey(email))) ?? null;
}

export async function saveAssistantConversation(email: string, conversation: unknown): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  return writeJson(assistantKey(email), conversation);
}

export async function clearAssistantConversation(email: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const response = await redis(`del/${encodeURIComponent(assistantKey(email))}`);
  return Boolean(response);
}


// ---- Merged from White Glove Itineraries ---------------------------------


/**
 * A best-effort distributed lease — SET NX PX. Succeeds for exactly one caller
 * across every instance for `ms`, then auto-expires so a crashed holder never
 * wedges it. Used to keep the in-process scheduler (lib/cron-scheduler.ts) from
 * running the same tick on every replica: duplicate client reminders and
 * multiplied paid flight lookups. Returns false when storage is unavailable —
 * the scheduler treats that as "skip", which is the safe side (a missed tick,
 * not a doubled send).
 */
export async function tryAcquireLease(name: string, ms: number): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const key = `white-glove:lease:${name}`;
  const token = randomBytes(8).toString("base64url");
  const res = await redis<string>(`set/${encodeURIComponent(key)}/${token}/NX/PX/${ms}`);
  return res?.result === "OK";
}


/**
 * Has this trip been started at all?
 *
 * WHY IT EXISTS. withTrips() answers "what trips does this account have",
 * and for an account still on the old single-trip shape it answers by
 * SYNTHESIZING one out of data.itinerary — which is right, because that
 * itinerary is a real trip somebody planned. For an account with nothing at
 * all it synthesizes an empty "My trip", which is also right for the planner
 * (you have to open something) and wrong for anything that counts trips: a new
 * advisor would be told they had one active trip before they had made any.
 *
 * The advisor dashboard tried to dodge that by reading data.trips directly and
 * skipping withTrips entirely. That fixed the phantom and broke the real case:
 * an account whose trip is still in the legacy slot has an empty data.trips, so
 * the dashboard showed "Start your first trip" while the planner, the pipeline
 * and every other screen showed the trip. Empty and wrong, on the one screen
 * meant to say how the business is doing.
 *
 * So: take withTrips' answer, and drop what has nothing in it. A trip with a
 * name somebody chose, a client, a date, a stop, a traveller, a proposal or a
 * balance has been started. One with none of those is the placeholder, whether
 * it was synthesized just now or saved empty months ago — and either way there
 * is nothing on it to count.
 */
export function tripIsStarted(trip: SavedTrip): boolean {
  const itinerary = trip.itinerary;
  // The one string that means "nobody has named this". emptyItinerary() puts it
  // on the title and withTrips falls back to it for the name, so a trip
  // carrying it has not been named — it has been left alone.
  const UNTITLED = "My trip";
  const named = trip.name?.trim();
  const titled = itinerary?.title?.trim();
  return Boolean(
    (named && named !== UNTITLED) ||
      (titled && titled !== UNTITLED) ||
      trip.client?.trim() ||
      trip.advisor?.trim() ||
      trip.proposal ||
      trip.balance ||
      trip.shareId ||
      itinerary?.startDate ||
      itinerary?.endDate ||
      itinerary?.flights?.length ||
      itinerary?.lodging?.length ||
      itinerary?.activities?.length ||
      itinerary?.travelers?.length ||
      trip.route?.length,
  );
}


/** One share link, and the two dates that say whether it has been used. */
export type TripLinkStatus = {
  shareId: string;
  /** "The trip link" or a traveller's name — what the advisor called it. */
  label: string;
  /** Live links can still record an open; stopped ones are frozen. */
  live: boolean;
  opens: ShareOpens;
  /**
   * The line to show, worked out on the server.
   *
   * Computed here rather than in the browser for two reasons the codebase
   * already settled: a component may not read a clock while it renders, and
   * the day shown has to be the day where the TRIP is — which needs the
   * itinerary's coordinates, and those never leave the server.
   */
  status: OpenStatus;
};


/**
 * Every door into one trip, named the way the advisor would name it.
 *
 * The trip-wide link first, then each traveller's own, then the ones that have
 * been stopped. Dates are left empty here — summarize() is synchronous and the
 * open records are separate keys; withLinkOpens() below fills them in for the
 * screens that show status, so the many callers that only want trip names pay
 * nothing for it.
 */
/** What a link shows before withLinkOpens has read its record. */
const BLANK_STATUS: OpenStatus = { text: "Not opened yet", detail: "", state: "unopened" };


function linksOf(t: SavedTrip): TripLinkStatus[] {
  const links: TripLinkStatus[] = [];
  if (t.shareId) links.push({ shareId: t.shareId, label: "The trip link", live: true, opens: {}, status: BLANK_STATUS });
  for (const [travelerId, token] of Object.entries(t.travelerShares ?? {})) {
    if (!token || token === t.shareId) continue;
    const traveler = t.itinerary?.travelers?.find((p) => p.id === travelerId);
    links.push({ shareId: token, label: traveler?.name?.trim() || "A traveller's own link", live: true, opens: {}, status: BLANK_STATUS });
  }
  for (const token of t.revokedShareIds ?? []) {
    if (!token || links.some((l) => l.shareId === token)) continue;
    links.push({ shareId: token, label: "A stopped link", live: false, opens: {}, status: BLANK_STATUS });
  }
  return links;
}


/**
 * Fill in when each link was opened, and the line that says so.
 *
 * One read per link, and only for trips that have one — an account sharing
 * nothing costs nothing. Kept out of summarize() deliberately: getTrips is
 * called by screens that only want names and dates, and none of them should
 * pay for a status they do not draw.
 */
export async function withLinkOpens(email: string, now = new Date().toISOString()): Promise<TripSummary[]> {
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  const summaries = summarize(trips, activeId);
  return Promise.all(
    summaries.map(async (summary) => {
      if (summary.links.length === 0) return summary;
      const zone = tripTimeZone(trips.find((t) => t.id === summary.id)?.itinerary);
      const links = await Promise.all(
        summary.links.map(async (link) => {
          const opens = await readShareOpens(link.shareId).catch(() => ({}) as ShareOpens);
          return { ...link, opens, status: openStatus(opens, now, zone) };
        }),
      );
      return { ...summary, links };
    }),
  );
}


/** How close two edits must be to read as one sitting. Beyond it, a fresh
 *  round of changes earns its own entry — and its own unread mark, which
 *  matters for a client whose read state is kept per alert id in their own
 *  browser rather than in the server's `acknowledged` flag. */
const CHANGE_COALESCE_MS = 30 * 60 * 1000;


/**
 * Fold a fresh plan-change into a trip's alerts. A burst of edits in one
 * sitting should read as one "Trip updated", not a wall of them — so while the
 * newest alert is a still-unseen itinerary_update from within the last
 * half-hour, this refreshes that one in place (newest wording, newest time)
 * rather than adding another. A later round of edits, or one after the
 * traveler has read this, starts a fresh entry. Alerts are stored oldest-first,
 * so the last element is the newest.
 */
function coalesceItineraryChange(
  alerts: TripAlert[],
  change: ItineraryChange,
  now: string,
  idFor: () => string,
): TripAlert[] {
  const last = alerts[alerts.length - 1];
  const recent = last ? Date.parse(now) - Date.parse(last.createdAt) < CHANGE_COALESCE_MS : false;
  if (last && last.kind === "itinerary_update" && !last.acknowledged && recent) {
    // Fold in place so a burst of edits reads as one entry, but with a FRESH
    // id. A client's read state is kept per alert id in their own browser (the
    // owner's `acknowledged` flag never reaches them), so reusing the id would
    // leave a change they made after the client already read the entry looking
    // already-seen. A new id restores the unread signal; the feed still shows
    // one line, since the old entry is dropped.
    return [...alerts.slice(0, -1), { id: idFor(), kind: "itinerary_update", title: change.title, note: change.note, targets: change.targets, createdAt: now, acknowledged: false }];
  }
  return [
    ...alerts,
    { id: idFor(), kind: "itinerary_update", title: change.title, note: change.note, targets: change.targets, createdAt: now, acknowledged: false },
  ];
}


/**
 * Merge one payment attempt into a ledger, keyed on the intent AND its outcome.
 * Returns the new payments array, or null when nothing should change. Pulled
 * out of recordPayment as pure logic so the idempotency rules can be pinned by
 * a test without a live store. See recordPayment for why the id alone is not a
 * safe key (a declined attempt and its successful retry share one intent id).
 */
export function mergePaymentRecord(existing: PaymentRecord[], record: PaymentRecord): PaymentRecord[] | null {
  const sameIntent = existing.filter((p) => p.stripePaymentIntentId === record.stripePaymentIntentId);
  // Same intent, same outcome → a retried or double-delivered webhook. No-op.
  if (sameIntent.some((p) => p.status === record.status)) return null;
  // A failure arriving after this intent already succeeded is stale — drop it.
  if (record.status === "failed" && sameIntent.some((p) => p.status === "succeeded")) return null;
  // A success supersedes any earlier failed attempt on the same intent, rather
  // than sitting behind it where paidCentsFor would never count the money.
  const kept =
    record.status === "succeeded"
      ? existing.filter((p) => !(p.stripePaymentIntentId === record.stripePaymentIntentId && p.status === "failed"))
      : existing;
  return [...kept, record];
}


/** Mark every alert on this trip read at once — what opening the Changes
 *  screen does, rather than dismissing them one by one. No-op, and reported as
 *  success, when they were all already read. */
export async function acknowledgeAllAlerts(email: string, tripId: string): Promise<boolean> {
  if (!hasAccountStorage()) return false;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return false;
  if (!(trip.alerts ?? []).some((a) => !a.acknowledged)) return true;
  const nextTrips = trips.map((t) =>
    t.id === tripId
      ? { ...t, alerts: (t.alerts ?? []).map((a) => (a.acknowledged ? a : { ...a, acknowledged: true })), updatedAt: new Date().toISOString() }
      : t,
  );
  return Boolean(await writeTrips(normalized, nextTrips, activeId));
}


/** Longest a hand-sent advisor alert may be — a line or two, not an essay. */
export const ADVISOR_ALERT_MAX = 280;


/**
 * A note the advisor sends the traveler by hand — "your driver is running
 * twenty minutes late", "the museum opens an hour later than we thought". It
 * lands on the same Changes feed as everything else and, like a flight change,
 * is pushed straight to any device following the trip. Nothing a data feed
 * would ever produce; this is the one alert a person types.
 *
 * Returns the created alert, or null if it could not be stored (no trip, no
 * storage) — the caller reports that rather than pretending it was sent.
 */
export async function sendAdvisorAlert(email: string, tripId: string, text: string): Promise<TripAlert | null> {
  if (!hasAccountStorage()) return null;
  const clean = text.trim().slice(0, ADVISOR_ALERT_MAX);
  if (!clean) return null;
  const normalized = normalizeId(email);
  const data = await getAccountData(normalized);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === tripId);
  if (!trip) return null;

  const alert: TripAlert = {
    id: tripAlertId(),
    kind: "advisor_alert",
    title: "From your travel advisor",
    note: clean,
    createdAt: new Date().toISOString(),
    acknowledged: false,
  };
  const nextTrips = trips.map((t) =>
    t.id === tripId ? { ...t, alerts: [...(t.alerts ?? []), alert], updatedAt: new Date().toISOString() } : t,
  );
  if (!(await writeTrips(normalized, nextTrips, activeId))) return null;

  if (trip.pushSubscriptions?.length) {
    await notifySubscribers(normalized, tripId, [alert]).catch((error) =>
      console.error("[account-store] advisor alert push failed:", error),
    );
  }
  return alert;
}


/* ---- the advisor's OWN devices (account-level push) -----------------------
 *
 * The advisor opts in once, in their app, and is then told when a client writes
 * back on ANY of their trips. So the subscription lives on the account, not a
 * trip — one list of the advisor's devices, read whenever a client message
 * needs to reach them.
 */

/** The advisor's subscribed devices. */
export async function readAccountPushSubscriptions(email: string): Promise<PushSubscriptionRecord[]> {
  const data = await getAccountData(normalizeId(email));
  return data.pushSubscriptions ?? [];
}


/**
 * One trip's own history — proposal, form, payment and add-on events in the
 * order they should be read (most recent first). Resolves the trip the same
 * way every per-trip screen does: the one named in `?trip=` when the advisor
 * opened it from a specific trip, otherwise whichever is open on the account.
 * The advisor's own read; a client never reaches this.
 */
export async function getTripActivity(
  email: string,
  wanted?: string,
): Promise<{ tripId: string; tripName: string; activity: ActivityEntry[] } | null> {
  const data = await getAccountData(email);
  const { trips, activeId } = withTrips(data);
  const trip = trips.find((t) => t.id === (wanted || activeId)) ?? trips[0];
  if (!trip) return null;
  return {
    tripId: trip.id,
    tripName: trip.client?.trim() || trip.name || trip.itinerary.title || "This trip",
    activity: recentActivity(trip.activity ?? []),
  };
}


// ---- Itinerary sharing ------------------------------------------------

function shareOpensKey(shareId: string) {
  return `white-glove:share-opens:${shareId}`;
}


/**
 * WHETHER THE TRAVELLER HAS OPENED THIS LINK, kept apart from the link itself.
 *
 * Its own key rather than a field on the share record, for one reason that
 * decides the design: stopTripShare DELETES the share record, and the advisor
 * still needs to see that the client opened it twice before it was stopped. A
 * field would go with the link; this outlives it, and is where `revokedAt` is
 * written so a stopped link refuses later opens rather than merely failing to
 * receive them.
 *
 * Two timestamps. Nothing else is stored — see lib/share-opens.ts for what
 * that promise is and why it is not negotiable.
 */
export async function readShareOpens(shareId: string): Promise<ShareOpens> {
  if (!shareId) return {};
  return (await readJson<ShareOpens>(shareOpensKey(shareId))) ?? {};
}


/**
 * Record that somebody who is not the owner opened this link.
 *
 * BEST EFFORT, ALWAYS. A traveller opening their itinerary on a train must
 * never see an error because a status write failed, so every caller ignores
 * the result and this never throws. Returns false when nothing was written —
 * the link is stopped, or the store is not configured.
 */
export async function recordShareOpen(shareId: string, at = new Date().toISOString()): Promise<boolean> {
  if (!shareId || !hasAccountStorage()) return false;
  const current = await readShareOpens(shareId);
  if (!accepting(current)) return false;
  const next = withOpen(current, at);
  if (next.firstOpenedAt === current.firstOpenedAt && next.lastOpenedAt === current.lastOpenedAt) return false;
  return writeJson(shareOpensKey(shareId), next);
}


/** Freeze the record when a link is stopped. Keeps the history, takes no more. */
export async function markShareRevoked(shareId: string, at = new Date().toISOString()): Promise<void> {
  if (!shareId || !hasAccountStorage()) return;
  const current = await readShareOpens(shareId);
  if (current.revokedAt) return;
  await writeJson(shareOpensKey(shareId), withRevoked(current, at));
}

export { accountCookieName };
