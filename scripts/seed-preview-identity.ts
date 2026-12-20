/**
 * Seeds a PREVIEW-ONLY Redis with a QA organizer, a QA trip with two
 * travelers (one with their own email account, one code-only), their
 * personal codes and a short sample chat, so the identity routes and the
 * trip chat can be exercised on a Worker preview. Run:
 *
 *   set -a; . /workspace/wgi-notes/secure/preview-identity-secrets.env; set +a
 *   WGI_PREVIEW_SEED_OUT=/workspace/wgi-notes/secure/preview-qa-seed.txt \
 *     npx tsx scripts/seed-preview-identity.ts
 *
 * It needs the same WGI_IDENTITY_SECRET the preview was given (codes are
 * stored as HMACs of it). Credentials go to the output file (mode 600) and
 * are never printed. It refuses to run against a Redis that already holds a
 * lot of data (a production-sized database), and re-running rotates the
 * codes and passwords. Nothing here touches production.
 */
import Module from "node:module";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { writeFileSync, chmodSync } from "node:fs";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(process.cwd(), "tests", "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const MAX_EXISTING_KEYS = 2000;
const OWNER = "qa-organizer@example.com";
const TRAVELER_EMAIL = "qa-traveler@example.com";

async function redis<T = unknown>(args: (string | number)[]): Promise<T> {
  const url = process.env.UPSTASH_REDIS_REST_URL!;
  const response = await fetch(url.replace(/\/$/, ""), {
    method: "POST", headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const data = await response.json() as { result: T; error?: string };
  if (!response.ok || data.error) throw new Error(`Redis said no: ${data.error ?? response.status}`);
  return data.result;
}

function password(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(16);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("") + "-9";
}

async function main() {
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "WGI_IDENTITY_SECRET", "WHITE_GLOVE_SESSION_SECRET", "WGI_PREVIEW_SEED_OUT"]) {
    if (!process.env[name]) throw new Error(`${name} is not set.`);
  }
  process.env.WGI_TRAVELER_CODES = "1";
  const size = await redis<number>(["DBSIZE"]);
  if (size > MAX_EXISTING_KEYS) throw new Error(`This Redis already holds ${size} keys. It does not look like a preview database; stopping.`);

  const { deriveExistingPasswordHash } = await import("../lib/account-password-derivation");
  const { issuePersonalCode, tripGroup } = await import("../lib/traveler-identity");
  const { sendTripGroup } = await import("../lib/trip-group-store");
  const { SAMPLE_ITINERARY } = await import("../data/sample-itinerary");

  const now = new Date().toISOString();
  const shareId = randomBytes(15).toString("base64url");
  const door = randomBytes(15).toString("base64url");
  const pw = { organizer: password(), traveler: password() };
  const account = (email: string, name: string, plain: string) => {
    const salt = randomBytes(16).toString("hex");
    return { email, identityKind: "email", name, salt, passwordHash: deriveExistingPasswordHash(plain, salt), createdAt: now, verifiedAt: now };
  };
  const trip = {
    id: "qa-trip-1", name: "QA preview: Lake Como", shareId, route: [], createdAt: now, updatedAt: now,
    travelerShares: { t1: door },
    // The sample itinerary's days, flights and stays, with our two QA travelers, so GET /api/native/v1/trips/{shareId} has a real trip to return.
    itinerary: {
      ...SAMPLE_ITINERARY,
      title: "QA preview: Lake Como",
      travelers: [
        { id: "t1", name: "Dina Preview", email: TRAVELER_EMAIL, hasOwnAccess: true },
        { id: "t2", name: "Moshe Preview" },
      ],
    },
  };
  await redis(["SET", `white-glove:account:${OWNER}`, JSON.stringify(account(OWNER, "QA Organizer", pw.organizer))]);
  await redis(["SET", `white-glove:account:${TRAVELER_EMAIL}`, JSON.stringify(account(TRAVELER_EMAIL, "Dina Preview", pw.traveler))]);
  await redis(["SET", `white-glove:account-data:${OWNER}`, JSON.stringify({ route: [], favorites: [], trips: [trip], activeTripId: trip.id, updatedAt: now })]);
  await redis(["SET", `white-glove:account-data:${TRAVELER_EMAIL}`, JSON.stringify({ route: [], favorites: [], updatedAt: now })]);
  await redis(["SET", `white-glove:itinerary-share:${shareId}`, JSON.stringify({ ownerEmail: OWNER, kind: "client" })]);
  await redis(["SET", `white-glove:traveler-share:${door}`, JSON.stringify({ ownerEmail: OWNER, tripId: trip.id, travelerId: "t1", invitedEmail: TRAVELER_EMAIL })]);
  await redis(["SET", `white-glove:traveler-invites:${TRAVELER_EMAIL}`, JSON.stringify([door])]);

  const dina = await issuePersonalCode(OWNER, trip.id, "t1");
  const moshe = await issuePersonalCode(OWNER, trip.id, "t2");
  if (!dina || !moshe) throw new Error("Could not issue the personal codes.");
  const group = await tripGroup(OWNER, trip.id);
  const who = (m: { id: string; name: string }) => ({ id: m.id, name: m.name, group });
  await sendTripGroup(who(dina.member), "Landed! Who has the hotel address?");
  await sendTripGroup(who(moshe.member), "Sending it now. Check Today in the app.");
  await sendTripGroup(who(dina.member), "Got it, thanks.");

  const out = [
    "# Preview-only QA data. Never use these on production. Written by scripts/seed-preview-identity.ts.",
    `TRIP_SHARE_ID=${shareId}`,
    `TRAVELER_1_NAME=Dina Preview`, `TRAVELER_1_PERSONAL_CODE=${dina.code}`, `TRAVELER_1_EMAIL=${TRAVELER_EMAIL}`, `TRAVELER_1_PASSWORD=${pw.traveler}`,
    `TRAVELER_1_DOOR_SHARE_ID=${door}`,
    `TRAVELER_2_NAME=Moshe Preview`, `TRAVELER_2_PERSONAL_CODE=${moshe.code}`, "TRAVELER_2_EMAIL=(none, code only)",
    `ORGANIZER_EMAIL=${OWNER}`, `ORGANIZER_PASSWORD=${pw.organizer}`,
    "",
  ].join("\n");
  writeFileSync(process.env.WGI_PREVIEW_SEED_OUT!, out, { mode: 0o600 });
  chmodSync(process.env.WGI_PREVIEW_SEED_OUT!, 0o600);
  console.log(`Seeded: 2 accounts, 1 trip, 2 travelers with personal codes, 3 chat messages. Details in ${process.env.WGI_PREVIEW_SEED_OUT} (not printed).`);
}
main().catch((error) => { console.error(String(error instanceof Error ? error.message : error)); process.exit(1); });
