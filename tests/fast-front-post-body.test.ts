import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { asNextRequest } from "../lib/light-trip-api";

const POST_PATHS = [
  "/api/account/login",
  "/api/native/v1/identity/login",
  "/api/native/v1/identity/google",
  "/api/native/v1/identity/redeem",
  "/api/native/v1/identity/refresh",
  "/api/native/v1/identity/revoke",
  "/api/trip-identity/claim",
  "/api/trip-identity/forget",
  "/api/trip-identity/me",
  "/api/trip-identity/members",
  "/api/trip-identity/merge",
  "/api/trip-identity/merge/undo",
  "/api/trip-group/sharing",
  "/api/native/v1/saved-bookings",
  "/api/native/v1/saved-bookings/ack",
  "/api/trip-group/ai-link",
];

describe("POST bodies stay readable through the worker chain", () => {
  it("cloning into the light request leaves the original body readable", async () => {
    for (const path of POST_PATHS) {
      const request = new Request("https://www.whitegloveitineraries.com" + path, {
        method: "POST",
        headers: { "content-type": "application/json", host: "www.whitegloveitineraries.com" },
        body: JSON.stringify({ email: "qa-organizer@example.com", password: "x" }),
      });
      const wrapped = asNextRequest(request);
      assert.equal((await wrapped.json() as { email: string }).email, "qa-organizer@example.com", path);
      assert.equal((await request.json() as { email: string }).email, "qa-organizer@example.com", path + " original");
    }
  });

  it("login through the real entry fetch is not a 500", async () => {
    (globalThis as { __WG_TEST_NEXT__?: { fetch(request: Request): Promise<Response> } }).__WG_TEST_NEXT__ = {
      async fetch(request: Request) {
        if (request.body) {
          try {
            await request.arrayBuffer();
          } catch (error) {
            return new Response(error instanceof Error ? error.message : "Body has already been used.", { status: 500 });
          }
        }
        return new Response("next-stub", { status: 404 });
      },
    };
    const mod: any = await import("../cloudflare-entry");
    const entry = mod.default?.fetch ? mod.default : mod.default.default;
    const ctx = { waitUntil() {}, passThroughOnException() {} };
    const routes: Array<[string, string]> = [
      ["POST", "/api/account/login"],
      ["POST", "/api/native/v1/identity/login"],
      ["POST", "/api/trip-identity/claim"],
      ["POST", "/api/trip-group/sharing"],
      ["POST", "/api/native/v1/saved-bookings/ack"],
      ["POST", "/api/trip-group/ai-link"],
      ["PATCH", "/api/trip-identity/me"],
      ["DELETE", "/api/trip-identity/forget"],
    ];
    for (const [method, path] of routes) {
      const request = new Request("https://www.whitegloveitineraries.com" + path, {
        method,
        headers: { "content-type": "application/json", host: "www.whitegloveitineraries.com", accept: "application/json" },
        body: JSON.stringify({ email: "qa-organizer@example.com", password: "wrong-password" }),
      });
      const response = await entry.fetch(request, {}, ctx);
      const text = await response.text();
      assert.notEqual(response.status, 500, method + " " + path + " " + text.slice(0, 120));
      assert.doesNotMatch(text, /Body has already been used/);
    }
  });
});
