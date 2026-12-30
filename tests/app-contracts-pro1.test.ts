import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { emptyItinerary } from "@/data/itinerary";
import { calendarFeedRetiredResponse, tripCalendarResponse, tripGoogleCalendarUrl } from "@/lib/trip-calendar";
import { ANDROID_FAMILY_FINGERPRINTS, ANDROID_FAMILY_PACKAGE, ASSETLINKS_PATH, ASSETLINKS_STATEMENTS, serveAssetLinks } from "@/lib/assetlinks";
import { ANDROID_APP_PACKAGES, isAndroidAppHeaders } from "@/lib/android-app";

describe("Calendar feed removal & direct add (web/pro-1)", () => {
  it("returns 410 Gone for retired calendar subscribe feed", async () => {
    const res = calendarFeedRetiredResponse();
    assert.equal(res.status, 410);
    assert.match(await res.text(), /retired/i);
  });

  it("route /i/[shareId]/calendar?subscribe=1 returns 410 Gone", async () => {
    const { GET } = await import("@/app/i/[shareId]/calendar/route");
    const req = new Request("https://whitegloveitineraries.com/i/demo123/calendar?subscribe=1");
    const res = await GET(req, { params: Promise.resolve({ shareId: "demo123" }) });
    assert.equal(res.status, 410);
  });

  it("route /t/[shareId]/calendar?subscribe=1 returns 410 Gone", async () => {
    const { GET } = await import("@/app/t/[shareId]/calendar/route");
    const req = new Request("https://whitegloveitineraries.com/t/demo123/calendar?subscribe=1");
    const res = await GET(req, { params: Promise.resolve({ shareId: "demo123" }) });
    assert.equal(res.status, 410);
  });

  it("keeps whole-trip and per-item .ics download and Google Calendar add link", async () => {
    const trip = {
      ...emptyItinerary(),
      title: "Lake Como",
      flights: [{ id: "f1", date: "2026-06-10", airline: "Delta", flightNo: "DL44", from: "JFK", to: "MXP", departTime: "18:00", arriveTime: "08:00" }],
      activities: [{ id: "a1", date: "2026-06-11", name: "Boat tour", address: "Como Pier" }],
    };
    const full = await tripCalendarResponse(trip, "share-1");
    assert.equal(full.status, 200);
    assert.match(full.headers.get("content-type") ?? "", /text\/calendar/);
    assert.match(full.headers.get("content-disposition") ?? "", /^attachment;/);
    const fullText = await full.text();
    assert.match(fullText, /Delta DL44/);
    assert.match(fullText, /Boat tour/);

    const single = await tripCalendarResponse(trip, "share-1", { itemId: "activity-a1" });
    assert.equal(single.status, 200);
    const singleText = await single.text();
    assert.match(singleText, /Boat tour/);
    assert.doesNotMatch(singleText, /Delta DL44/);

    const missing = await tripCalendarResponse(trip, "share-1", { itemId: "nope" });
    assert.equal(missing.status, 404);

    const gcal = tripGoogleCalendarUrl({ title: "Lake Como", startDate: "2026-06-10", endDate: "2026-06-14", location: "Como" });
    assert.ok(gcal);
    assert.ok(gcal.startsWith("https://calendar.google.com/calendar/render?"));
    assert.match(gcal, /action=TEMPLATE/);
    assert.match(gcal, /dates=20260610%2F20260615/);
  });

  it("removes subscribe/webcal links from CompanionApp UI", () => {
    const src = fs.readFileSync(path.join(process.cwd(), "components/companion/CompanionApp.tsx"), "utf8");
    assert.doesNotMatch(src, /subscribe=1/);
    assert.doesNotMatch(src, /Subscribe to trip calendar/i);
    assert.doesNotMatch(src, /webcal:\/\//i);
    assert.match(src, /Download trip calendar/);
    assert.match(src, /Add to Google Calendar/);
  });
});

describe("Android App Links (/.well-known/assetlinks.json)", () => {
  it("serves 200 application/json with no redirect on the light path for com.whitegloveitineraries.family", async () => {
    const res = serveAssetLinks(new Request(`https://whitegloveitineraries.com${ASSETLINKS_PATH}`));
    assert.ok(res);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("location"), null);
    assert.match(res.headers.get("content-type") ?? "", /^application\/json/i);
    const body = await res.json() as Array<{ relation: string[]; target: { namespace: string; package_name: string; sha256_cert_fingerprints: string[] } }>;
    const family = body.find((entry) => entry.target.package_name === ANDROID_FAMILY_PACKAGE);
    assert.ok(family, "expected com.whitegloveitineraries.family entry");
    assert.equal(family.target.sha256_cert_fingerprints.length, 2);
    assert.deepEqual(family.target.sha256_cert_fingerprints, [...ANDROID_FAMILY_FINGERPRINTS]);
    assert.ok(!JSON.stringify(body).includes("FA:C6"), "debug key must never appear in assetlinks.json");

    const head = serveAssetLinks(new Request(`https://whitegloveitineraries.com${ASSETLINKS_PATH}`, { method: "HEAD" }));
    assert.ok(head);
    assert.equal(head.status, 200);
    assert.equal(await head.text(), "");
  });

  it("stays in exact sync with public/.well-known/assetlinks.json and cloudflare-worker.ts", () => {
    const fileJson = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public/.well-known/assetlinks.json"), "utf8"));
    assert.deepEqual(fileJson, ASSETLINKS_STATEMENTS);
    assert.ok((ANDROID_APP_PACKAGES as readonly string[]).includes(ANDROID_FAMILY_PACKAGE));
    assert.equal(isAndroidAppHeaders((n) => (n === "x-requested-with" ? ANDROID_FAMILY_PACKAGE : null)), true);
    const workerSrc = fs.readFileSync(path.join(process.cwd(), "cloudflare-worker.ts"), "utf8");
    assert.ok(workerSrc.includes("serveAssetLinks(request)"));
  });
});

describe("Native forgot-password, reset-password, and accept-invitation endpoints", () => {
  const savedEnv: Record<string, string | undefined> = {};
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    for (const k of [
      "UPSTASH_REDIS_REST_URL",
      "UPSTASH_REDIS_REST_TOKEN",
      "WGI_IDENTITY_SECRET",
      "WHITE_GLOVE_SESSION_SECRET",
      "RESEND_API_KEY",
      "WGI_TRAVELER_CODES",
    ]) {
      savedEnv[k] = process.env[k];
    }
    process.env.WGI_IDENTITY_SECRET = "test-native-identity-secret-32-bytes-long!!";
    process.env.WHITE_GLOVE_SESSION_SECRET = "test-session-secret-32-bytes-long!!";
    process.env.WGI_TRAVELER_CODES = "1";
    delete process.env.RESEND_API_KEY;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("forgot-password returns identical 200 response for existing and nonexistent emails, and rate-limits after 3 calls", async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    const { POST } = await import("@/app/api/native/v1/password/forgot/route");

    const bad = await POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/password/forgot", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.10" },
      body: JSON.stringify({ email: "" }),
    }));
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).code, "bad-request");

    const r1 = await POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/password/forgot", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.11" },
      body: JSON.stringify({ email: "nobody-1@example.com" }),
    }));
    const r2 = await POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/password/forgot", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.12" },
      body: JSON.stringify({ email: "nobody-2@example.com" }),
    }));
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    const j1 = await r1.json();
    const j2 = await r2.json();
    assert.deepEqual(j1, { ok: true });
    assert.deepEqual(j1, j2);

    // Rate limit: 3 allowed per IP, 4th returns 429 with Retry-After
    for (let i = 0; i < 3; i++) {
      const ok = await POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/password/forgot", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.55" },
        body: JSON.stringify({ email: `rl-${i}@example.com` }),
      }));
      assert.equal(ok.status, 200);
    }
    const blocked = await POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/password/forgot", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.55" },
      body: JSON.stringify({ email: "rl-3@example.com" }),
    }));
    assert.equal(blocked.status, 429);
    assert.ok(blocked.headers.get("retry-after"));
  });

  it("reset-password validates input, rejects invalid code, and rate-limits after 6 attempts", async () => {
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    const { POST } = await import("@/app/api/native/v1/password/reset/route");

    const missing = await POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/password/reset", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.60" },
      body: JSON.stringify({ email: "a@example.com", code: "123456" }),
    }));
    assert.equal(missing.status, 400);

    for (let i = 0; i < 6; i++) {
      const bad = await POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/password/reset", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.61" },
        body: JSON.stringify({ email: "a@example.com", code: "000000", password: "ValidPassword123!" }),
      }));
      assert.equal(bad.status, 400);
    }
    const limited = await POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/password/reset", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.61" },
      body: JSON.stringify({ email: "a@example.com", code: "000000", password: "ValidPassword123!" }),
    }));
    assert.equal(limited.status, 429);
    assert.ok(limited.headers.get("retry-after"));
  });

  it("accept-invitation enforces Bearer auth, email-backed account, identity match, active membership, and single-use", async () => {
    const { POST } = await import("@/app/api/native/v1/invites/accept/route");
    const { signToken } = await import("@/lib/identity-crypto");

    process.env.UPSTASH_REDIS_REST_URL = "https://redis.test";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";

    // 1. Missing Bearer -> 401
    const unauth = await POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/invites/accept", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.70" },
      body: JSON.stringify({ invite: "a".repeat(43) }),
    }));
    assert.equal(unauth.status, 401);

    const exp = Math.floor(Date.now() / 1000) + 3600;
    const codeTok = await signToken("wgia1", { f: "fam-code", g: "grp1", m: "mem-code", e: exp });
    const emailTok = await signToken("wgia1", { f: "fam-email", g: "grp1", m: "mem-email", e: exp });

    let evalResult = "mismatch";
    const familyRows: Record<string, string[]> = {
      "fam-code": ["via", "code", "owner", "org@example.com", "trip", "t1", "member", "mem-code", "group", "grp1", "share", "share1", "tshare", "share1", "cv", "1"],
      "fam-email": ["via", "email", "email", "invitee@example.com", "owner", "org@example.com", "trip", "t1", "member", "mem-email", "group", "grp1", "share", "share2", "tshare", "share2", "cv", "1"],
    };
    const memberRows: Record<string, string> = {
      "mem-code": JSON.stringify({ id: "mem-code", name: "Guest", role: "traveler", travelerId: "tr1", status: "active", cv: 1 }),
      "mem-email": JSON.stringify({ id: "mem-email", name: "Invitee", role: "traveler", travelerId: "tr2", status: "active", cv: 1 }),
    };

    globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
      const u = String(url);
      const parsed = JSON.parse(String(init?.body ?? "[]")) as unknown[];
      if (u.endsWith("/pipeline")) {
        const cmds = parsed as unknown[][];
        const results = cmds.map((cmd) => {
          if (cmd[0] === "HGETALL") {
            const key = String(cmd[1] ?? "");
            if (key.includes("fam-code")) return { result: familyRows["fam-code"] };
            if (key.includes("fam-email")) return { result: familyRows["fam-email"] };
          }
          if (cmd[0] === "HGET") {
            const field = String(cmd[2] ?? "");
            if (memberRows[field]) return { result: memberRows[field] };
          }
          if (cmd[0] === "INCR") return { result: 1 };
          if (cmd[0] === "EXPIRE" || cmd[0] === "TTL") return { result: 60 };
          return { result: null };
        });
        return new Response(JSON.stringify(results), { status: 200 });
      }
      if (parsed[0] === "HGETALL") {
        const key = String(parsed[1] ?? "");
        if (key.includes("fam-code")) return new Response(JSON.stringify({ result: familyRows["fam-code"] }), { status: 200 });
        if (key.includes("fam-email")) return new Response(JSON.stringify({ result: familyRows["fam-email"] }), { status: 200 });
      }
      if (parsed[0] === "HGET") {
        const field = String(parsed[2] ?? "");
        if (memberRows[field]) return new Response(JSON.stringify({ result: memberRows[field] }), { status: 200 });
      }
      if (parsed[0] === "EVAL") {
        return new Response(JSON.stringify({ result: evalResult }), { status: 200 });
      }
      if (parsed[0] === "INCR") return new Response(JSON.stringify({ result: 1 }), { status: 200 });
      if (parsed[0] === "EXPIRE" || parsed[0] === "TTL") return new Response(JSON.stringify({ result: 60 }), { status: 200 });
      return new Response(JSON.stringify({ result: null }), { status: 200 });
    }) as typeof fetch;

    // 2. Code-only traveler (no email) -> 403 account-required
    const noEmail = await POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/invites/accept", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${codeTok}`,
        "x-forwarded-for": "198.51.100.71",
      },
      body: JSON.stringify({ invite: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef0123456789_" }),
    }));
    assert.equal(noEmail.status, 403);
    assert.equal((await noEmail.json()).code, "account-required");

    const callAccept = () => POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/invites/accept", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${emailTok}`,
        "x-forwarded-for": "198.51.100.72",
      },
      body: JSON.stringify({ invite: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef0123456789_" }),
    }));

    evalResult = "mismatch";
    const mismatchRes = await callAccept();
    assert.equal(mismatchRes.status, 403);
    assert.equal((await mismatchRes.json()).code, "identity-mismatch");

    evalResult = "inactive-trip";
    const inactiveRes = await callAccept();
    assert.equal(inactiveRes.status, 403);
    assert.equal((await inactiveRes.json()).code, "invitation-inactive");

    evalResult = "accepted:tripShare99";
    const okRes = await callAccept();
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.deepEqual(okBody, { ok: true, trip: { shareId: "tripShare99" } });

    evalResult = "already-used";
    const usedRes = await callAccept();
    assert.equal(usedRes.status, 409);
    assert.equal((await usedRes.json()).code, "invitation-used");
  });

  it("identity/* alias paths delegate identically to password/* and invites/* handlers", async () => {
    const [f1, f2, r1, r2, a1, a2] = await Promise.all([
      import("@/app/api/native/v1/identity/forgot-password/route"),
      import("@/app/api/native/v1/password/forgot/route"),
      import("@/app/api/native/v1/identity/reset-password/route"),
      import("@/app/api/native/v1/password/reset/route"),
      import("@/app/api/native/v1/identity/accept-invitation/route"),
      import("@/app/api/native/v1/invites/accept/route"),
    ]);
    assert.equal(typeof f1.POST, "function");
    assert.equal(typeof f2.POST, "function");
    assert.equal(typeof r1.POST, "function");
    assert.equal(typeof r2.POST, "function");
    assert.equal(typeof a1.POST, "function");
    assert.equal(typeof a2.POST, "function");

    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    const forgotRes = await f1.POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/identity/forgot-password", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.88" },
      body: JSON.stringify({ email: "alias-check@example.com" }),
    }));
    assert.equal(forgotRes.status, 200);
    assert.deepEqual(await forgotRes.json(), { ok: true });

    const resetRes = await r1.POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/identity/reset-password", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.89" },
      body: JSON.stringify({ email: "alias-check@example.com" }),
    }));
    assert.equal(resetRes.status, 400);
    assert.equal((await resetRes.json()).code, "bad-request");

    const acceptRes = await a1.POST(new NextRequest("https://whitegloveitineraries.com/api/native/v1/identity/accept-invitation", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.90" },
      body: JSON.stringify({ invite: "a".repeat(43) }),
    }));
    assert.equal(acceptRes.status, 401);
  });
});
