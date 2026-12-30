/**
 * Seeds a newly created preview Redis with the QA accounts and the Lake Como
 * QA trip. Called by scripts/preview-redis-reset.mjs. Prints emails and codes,
 * never passwords or tokens.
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

function password(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(16);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("") + "-9";
}

async function redis<T = unknown>(args: (string | number)[]): Promise<T> {
  const url = process.env.UPSTASH_REDIS_REST_URL!;
  const created = process.env.WGI_PREVIEW_REDIS_CREATED_URL!;
  if (url.replace(/\/$/, "") !== created.replace(/\/$/, "")) throw new Error("Refusing a write that is not to the newly created database.");
  const response = await fetch(url.replace(/\/$/, ""), {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.UPSTASH_REDIS_REST_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const data = await response.json() as { result: T; error?: string };
  if (!response.ok || data.error) throw new Error(`Redis said no: ${data.error ?? response.status}`);
  return data.result;
}

async function main() {
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "WGI_PREVIEW_REDIS_CREATED_URL", "WGI_QA_TEST_ACCOUNTS"]) {
    if (!process.env[name]) throw new Error(`${name} is not set.`);
  }
  const emails = (process.env.WGI_QA_TEST_ACCOUNTS ?? "").split(",").map((item) => item.trim().toLowerCase()).filter((item) => item.includes("@"));
  if (!emails.includes("enove@mail.grokbot.com")) throw new Error("WGI_QA_TEST_ACCOUNTS must include enove@mail.grokbot.com.");
  const size = await redis<number>(["DBSIZE"]);
  if (size > MAX_EXISTING_KEYS) throw new Error(`This Redis already holds ${size} keys. It does not look like a preview database; stopping.`);

  const { deriveExistingPasswordHash } = await import("../lib/account-password-derivation");
  const { qaLakeComoItinerary, QA_LAKE_COMO_TRIP_ID, QA_LAKE_COMO_TITLE } = await import("../data/qa-lake-como-trip");

  const now = new Date().toISOString();
  const shareId = randomBytes(15).toString("base64url");
  const owner = emails[0]!;
  const secrets: string[] = ["# Preview-only QA passwords. Never print these."];
  const trip = {
    id: QA_LAKE_COMO_TRIP_ID,
    name: QA_LAKE_COMO_TITLE,
    shareId,
    route: [],
    createdAt: now,
    updatedAt: now,
    itinerary: qaLakeComoItinerary(),
  };

  for (const email of emails) {
    const plain = password();
    const salt = randomBytes(16).toString("hex");
    const account = { email, identityKind: "email", name: "QA " + email.split("@")[0], salt, passwordHash: deriveExistingPasswordHash(plain, salt), createdAt: now, verifiedAt: now, qaTest: true };
    await redis(["SET", `white-glove:account:${email}`, JSON.stringify(account)]);
    const data = email === owner
      ? { route: [], favorites: [], trips: [trip], activeTripId: trip.id, updatedAt: now }
      : { route: [], favorites: [], updatedAt: now };
    await redis(["SET", `white-glove:account-data:${email}`, JSON.stringify(data)]);
    secrets.push(`${email}=${plain}`);
    console.log("account " + email);
  }
  await redis(["SET", `white-glove:itinerary-share:${shareId}`, JSON.stringify({ ownerEmail: owner, kind: "client" })]);
  console.log("trip " + trip.id);
  console.log("share " + shareId);

  const out = process.env.WGI_PREVIEW_SEED_OUT;
  if (out) {
    writeFileSync(out, secrets.join("\n") + "\n", { mode: 0o600 });
    chmodSync(out, 0o600);
  }
}

main().catch((error) => { console.error(String(error instanceof Error ? error.message : error)); process.exit(1); });
