/** Local-only registration/verification test. Email delivery is not simulated as success. */
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createAccount } from "../lib/account-store";
import { SAMPLE_ITINERARIES, undatedSample } from "../data/sample-itineraries";

const base = process.env.GROWTH_TEST_URL || "http://127.0.0.1:3002";
assert.equal(new URL(base).hostname, "127.0.0.1");
assert.equal(new URL(process.env.UPSTASH_REDIS_REST_URL || "https://invalid.test").hostname, "127.0.0.1");
const password = "Fictional-local-account-password-1!";
const identity = () => `growth-${randomBytes(6).toString("hex")}@example.test`;
async function post(path: string, body: unknown, cookie?: string) {
  return fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: base, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
}
async function main() {
  const registration = await post("/api/account/register", { email: identity(), password, name: "Fictional Traveler" });
  assert.equal(registration.status, 200);
  const registered = await registration.json() as { verificationRequired?: boolean; delivered?: boolean };
  assert.equal(registered.verificationRequired, true);
  assert.equal(registered.delivered, false, "Local email provider must not be configured");
  // The normal fixture setup function returns a verification code to its caller in this isolated store.
  const created = await createAccount(identity(), password, "Fictional Traveler");
  assert.ok(created.ok);
  const verified = await post("/api/account/verify", { email: created.email, code: created.verificationCode });
  assert.equal(verified.status, 200);
  const cookie = verified.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const sample = SAMPLE_ITINERARIES.find(s => s.slug === "five-days-in-switzerland")!;
  const imported = await post("/api/account/trips", { action: "import", itinerary: undatedSample(sample.itinerary) }, cookie);
  assert.equal(imported.status, 200);
  const createdSecond = await post("/api/account/trips", { action: "create", name: "Second trip" }, cookie);
  assert.equal(createdSecond.status, 200);
  const third = await post("/api/account/trips", { action: "create", name: "Third trip" }, cookie);
  assert.equal(third.status, 400);
  const trips = await fetch(`${base}/api/account/trips`, { headers: { Cookie: cookie } });
  assert.equal(trips.status, 200);
  const results = await trips.json() as { trips: unknown[] };
  assert.equal(results.trips.length, 2);
  console.log("PASS: public registration, actual verification endpoint with local fixture, authenticated template import and two-trip limit; provider delivery NOT tested");
}
void main().catch(error => { console.error(error instanceof Error ? error.message : "Local test failed"); process.exitCode = 1; });
