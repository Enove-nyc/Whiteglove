import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { serveLightGoogle } from "@/lib/light-google";
import { PENDING_COOKIE } from "@/lib/google-signin";

describe("light Google sign-in", () => {
  it("starts Google sign-in with state, nonce, PKCE and the pending cookie", async () => {
    process.env.GOOGLE_CLIENT_ID = "client-id.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "client-secret";
    const response = await serveLightGoogle(new Request("https://www.whitegloveitineraries.com/api/account/google/start?next=/account"));
    assert.ok(response);
    assert.equal(response.status, 307);
    const location = response.headers.get("location") ?? "";
    assert.match(location, /^https:\/\/accounts\.google\.com\//);
    const target = new URL(location);
    assert.equal(target.searchParams.get("redirect_uri"), "https://www.whitegloveitineraries.com/api/account/google/callback");
    assert.ok(target.searchParams.get("state"));
    assert.ok(target.searchParams.get("nonce"));
    assert.equal(target.searchParams.get("code_challenge_method"), "S256");
    assert.ok(target.searchParams.get("code_challenge"));
    const cookie = response.headers.get("set-cookie") ?? "";
    assert.match(cookie, new RegExp("^" + PENDING_COOKIE + "="));
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=lax/i);
    const raw = decodeURIComponent(cookie.split(";")[0].slice(PENDING_COOKIE.length + 1));
    const pending = JSON.parse(raw) as { state: string; nonce: string; verifier: string; next: string; redirectUri: string };
    assert.equal(pending.state, target.searchParams.get("state"));
    assert.equal(pending.nonce, target.searchParams.get("nonce"));
    assert.equal(pending.next, "/account");
    assert.equal(pending.redirectUri, "https://www.whitegloveitineraries.com/api/account/google/callback");
    assert.ok(pending.verifier);
  });

  it("rejects an open redirect in next", async () => {
    process.env.GOOGLE_CLIENT_ID = "client-id.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "client-secret";
    const response = await serveLightGoogle(new Request("https://www.whitegloveitineraries.com/api/account/google/start?next=https://evil.example"));
    assert.ok(response);
    const cookie = response.headers.get("set-cookie") ?? "";
    const raw = decodeURIComponent(cookie.split(";")[0].slice(PENDING_COOKIE.length + 1));
    const pending = JSON.parse(raw) as { next: string };
    assert.equal(pending.next, "/account");
  });

  it("sends a callback with a bad state back to login", async () => {
    process.env.GOOGLE_CLIENT_ID = "client-id.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "client-secret";
    process.env.UPSTASH_REDIS_REST_URL = process.env.UPSTASH_REDIS_REST_URL || "https://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || "test-token";
    const pending = encodeURIComponent(JSON.stringify({
      state: "expected-state",
      nonce: "nonce",
      verifier: "verifier",
      next: "/account",
      redirectUri: "https://www.whitegloveitineraries.com/api/account/google/callback",
    }));
    const response = await serveLightGoogle(new Request("https://www.whitegloveitineraries.com/api/account/google/callback?code=abc&state=wrong", {
      headers: { cookie: PENDING_COOKIE + "=" + pending },
    }));
    assert.ok(response);
    assert.equal(response.status, 307);
    const location = new URL(response.headers.get("location") ?? "", "https://www.whitegloveitineraries.com");
    assert.equal(location.pathname, "/login");
    assert.equal(location.searchParams.get("google"), "state");
  });
});
