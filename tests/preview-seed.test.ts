/**
 * The preview seed script (scripts/seed-preview-identity.ts), run against a
 * disposable local Redis, then the native identity routes, trip chat with a
 * bearer, and the payment routes with no Stripe configuration. Skipped when no
 * redis-server is installed. Nothing here touches production.
 */
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { after, before, describe, test } from "node:test";
import { NextRequest } from "next/server";
import { redisServerAvailable, startLoopback, type Loopback } from "./helpers/upstash-loopback";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};

const available = redisServerAvailable();
let lb: Loopback;
let seed: Record<string, string> = {};
let outFile = "";

// Async on purpose: the loopback Redis lives in this process, so a blocking spawn would starve it.
function seedRun(env: NodeJS.ProcessEnv): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn("npx", ["tsx", "scripts/seed-preview-identity.ts"], { env, cwd: path.join(__dirname, "..") });
    let stdout = ""; let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; }); child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

function req(url: string, init: { method?: string; body?: unknown; bearer?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": `10.1.0.${Math.floor(Math.random() * 250)}` };
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.bearer) headers.authorization = `Bearer ${init.bearer}`;
  return new NextRequest(new URL(url, "https://preview.example"), { method: init.method ?? (init.body !== undefined ? "POST" : "GET"), headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
}

describe("preview seed and native flow", { skip: !available && "redis-server is not installed" }, () => {
  before(async () => {
    lb = await startLoopback();
    outFile = path.join(mkdtempSync(path.join(tmpdir(), "seed-")), "seed.txt");
    const env = {
      ...process.env,
      UPSTASH_REDIS_REST_URL: lb.url, UPSTASH_REDIS_REST_TOKEN: lb.token,
      WGI_IDENTITY_SECRET: "preview-test-identity-secret-0123456789", WHITE_GLOVE_SESSION_SECRET: "preview-test-session-secret-0123456789",
      WGI_PREVIEW_SEED_OUT: outFile,
    };
    const run = await seedRun(env);
    assert.equal(run.status, 0, run.stderr);
    assert.ok(!run.stdout.includes(readFileSync(outFile, "utf8").match(/TRAVELER_1_PASSWORD=(.+)/)![1]), "the password is never printed");
    seed = Object.fromEntries(readFileSync(outFile, "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
    Object.assign(process.env, {
      UPSTASH_REDIS_REST_URL: lb.url, UPSTASH_REDIS_REST_TOKEN: lb.token,
      WGI_IDENTITY_SECRET: "preview-test-identity-secret-0123456789", WHITE_GLOVE_SESSION_SECRET: "preview-test-session-secret-0123456789",
      WGI_TRAVELER_CODES: "1",
    });
    for (const k of ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "STRIPE_PAYMENTS_WEBHOOK_SECRET", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY"]) delete process.env[k];
  });
  after(async () => { await lb?.stop(); });

  test("code redeem, me, refresh (rotating), then revoke", async () => {
    const redeem = await import("../app/api/native/v1/identity/redeem/route");
    const me = await import("../app/api/native/v1/identity/me/route");
    const refresh = await import("../app/api/native/v1/identity/refresh/route");
    const revoke = await import("../app/api/native/v1/identity/revoke/route");
    const r = await redeem.POST(req("/x", { body: { shareId: seed.TRIP_SHARE_ID, personalCode: seed.TRAVELER_2_PERSONAL_CODE } }));
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.participant.name, "Moshe Preview");
    assert.equal(j.via, "code");
    const who = await me.GET(req("/x", { bearer: j.accessToken }));
    assert.equal(who.status, 200);
    assert.equal((await who.json()).participant.id, j.participant.id);
    const next = await refresh.POST(req("/x", { body: { refreshToken: j.refreshToken } }));
    assert.equal(next.status, 200);
    const nj = await next.json();
    assert.notEqual(nj.refreshToken, j.refreshToken);
    const gone = await revoke.POST(req("/x", { bearer: nj.accessToken, body: {} }));
    assert.equal(gone.status, 200);
    const after = await me.GET(req("/x", { bearer: nj.accessToken }));
    assert.ok(after.status === 401 || after.status === 410, `expected the revoked token to fail, got ${after.status}`);
  });

  test("email login for the traveler with an account, and chat with the bearer (read, send, peek)", async () => {
    const login = await import("../app/api/native/v1/identity/login/route");
    const chat = await import("../app/api/trip-group/route");
    const l = await login.POST(req("/x", { body: { email: seed.TRAVELER_1_EMAIL, password: seed.TRAVELER_1_PASSWORD, shareId: seed.TRIP_SHARE_ID } }));
    assert.equal(l.status, 200);
    const j = await l.json();
    assert.equal(j.via, "email");
    assert.equal(j.participant.name, "Dina Preview");
    const read = await chat.POST(req("/api/trip-group", { bearer: j.accessToken, body: { code: seed.TRIP_SHARE_ID, action: "read", channel: "general" } }));
    assert.equal(read.status, 200);
    const rj = await read.json();
    assert.equal(rj.messages.length, 3);
    assert.equal(rj.member.id, j.participant.id);
    const sent = await chat.POST(req("/api/trip-group", { bearer: j.accessToken, body: { code: seed.TRIP_SHARE_ID, action: "send", channel: "general", text: "Test from the bearer" } }));
    assert.equal(sent.status, 200);
    const sj = await sent.json();
    assert.equal(sj.messages.at(-1).text, "Test from the bearer");
    assert.equal(sj.messages.at(-1).memberId, j.participant.id);
    const peek = await chat.POST(req("/api/trip-group", { bearer: j.accessToken, body: { code: seed.TRIP_SHARE_ID, action: "peek", channel: "general" } }));
    assert.equal((await peek.json()).mine, true);
    // No token and no account: still refused.
    const anon = await chat.POST(req("/api/trip-group", { body: { code: seed.TRIP_SHARE_ID, action: "read", channel: "general" } }));
    assert.equal(anon.status, 401);
  });

  test("payments are off without Stripe: a clear JSON state, never a crash", async () => {
    const login = await import("../app/api/native/v1/identity/login/route");
    const pay = await import("../app/api/pay/[shareId]/route");
    const l = await (await login.POST(req("/x", { body: { email: seed.TRAVELER_1_EMAIL, password: seed.TRAVELER_1_PASSWORD, shareId: seed.TRIP_SHARE_ID } }))).json();
    // The traveler's own door is the link that can pay; the whole-trip link of a two-traveler trip cannot.
    const door = { params: Promise.resolve({ shareId: seed.TRAVELER_1_DOOR_SHARE_ID }) };
    const get = await pay.GET(req(`/api/pay/${seed.TRAVELER_1_DOOR_SHARE_ID}`, { bearer: l.accessToken }), door);
    assert.equal(get.status, 200);
    const gj = await get.json();
    assert.equal(gj.available, false);
    assert.equal(gj.acceptsPayments, false);
    const post = await pay.POST(req(`/api/pay/${seed.TRAVELER_1_DOOR_SHARE_ID}`, { bearer: l.accessToken, body: {} }), door);
    assert.equal(post.status, 503);
    const pj = await post.json();
    assert.equal(pj.code, "payments-off");
    assert.match(pj.error, /aren't set up/);
    // The whole-trip link answers with clean JSON too.
    const whole = { params: Promise.resolve({ shareId: seed.TRIP_SHARE_ID }) };
    const wget = await pay.GET(req(`/api/pay/${seed.TRIP_SHARE_ID}`, { bearer: l.accessToken }), whole);
    assert.equal(wget.status, 200);
    assert.equal((await wget.json()).available, false);
  });

  test("the native trip route loads the seeded trip and honors the identity bearer", async () => {
    const redeem = await import("../app/api/native/v1/identity/redeem/route");
    const revoke = await import("../app/api/native/v1/identity/revoke/route");
    const trips = await import("../app/api/native/v1/trips/[shareId]/route");
    const ctx = (id: string) => ({ params: Promise.resolve({ shareId: id }) });
    const r = await (await redeem.POST(req("/x", { body: { shareId: seed.TRIP_SHARE_ID, personalCode: seed.TRAVELER_2_PERSONAL_CODE } }))).json();
    // Right after redeem, exactly as the app does: GET the trip with the bearer.
    const res = await trips.GET(req(`/api/native/v1/trips/${seed.TRIP_SHARE_ID}`, { bearer: r.accessToken }), ctx(seed.TRIP_SHARE_ID));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.trip?.title ?? body.title, "QA preview: Lake Como");
    // The same trip with no token still opens by its share code (unchanged behavior).
    assert.equal((await trips.GET(req(`/api/native/v1/trips/${seed.TRIP_SHARE_ID}`), ctx(seed.TRIP_SHARE_ID))).status, 200);
    // A bad token is a clean 401 the app can answer by refreshing.
    const bad = await trips.GET(req(`/api/native/v1/trips/${seed.TRIP_SHARE_ID}`, { bearer: "not-a-token" }), ctx(seed.TRIP_SHARE_ID));
    assert.equal(bad.status, 401);
    assert.equal((await bad.json()).code, "signin_required");
    // A token for this trip does not open another share code.
    const other = await trips.GET(req("/api/native/v1/trips/NOSUCHTRIPcode123", { bearer: r.accessToken }), ctx("NOSUCHTRIPcode123"));
    assert.ok(other.status === 404 || other.status === 401, `got ${other.status}`);
    // The traveler's own door link needs a signed-in identity: the bearer opens it, no credential does not.
    const door = seed.TRAVELER_1_DOOR_SHARE_ID;
    const login = await import("../app/api/native/v1/identity/login/route");
    const dina = await (await login.POST(req("/x", { body: { email: seed.TRAVELER_1_EMAIL, password: seed.TRAVELER_1_PASSWORD, shareId: seed.TRIP_SHARE_ID } }))).json();
    assert.equal((await trips.GET(req(`/api/native/v1/trips/${door}`), ctx(door))).status, 404);
    assert.equal((await trips.GET(req(`/api/native/v1/trips/${door}`, { bearer: dina.accessToken }), ctx(door))).status, 200);
    // After sign-out the token no longer opens it.
    await revoke.POST(req("/x", { bearer: dina.accessToken, body: {} }));
    assert.notEqual((await trips.GET(req(`/api/native/v1/trips/${door}`, { bearer: dina.accessToken }), ctx(door))).status, 200);
  });

  test("the credentials file is private and the seed refuses a database that looks like production", async () => {
    assert.equal(statSync(outFile).mode & 0o777, 0o600);
    for (let i = 0; i < 2100; i++) await lb.raw(["SET", `filler:${i}`, "x"]);
    const env = { ...process.env, UPSTASH_REDIS_REST_URL: lb.url, UPSTASH_REDIS_REST_TOKEN: lb.token, WGI_IDENTITY_SECRET: "x".repeat(40), WHITE_GLOVE_SESSION_SECRET: "y".repeat(40), WGI_PREVIEW_SEED_OUT: outFile + ".2" };
    const run = await seedRun(env);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /does not look like a preview database/);
    await lb.raw(["FLUSHDB"]).catch(() => undefined);
  });
});
