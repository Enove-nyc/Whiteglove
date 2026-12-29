import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { serveLightGoogle } from "@/lib/light-google";

describe("Google start when credentials are present", () => {
  it("redirects 307 to accounts.google.com with the site callback and client id", async () => {
    process.env.GOOGLE_CLIENT_ID = "configured-client.apps.googleusercontent.com";
    process.env.GOOGLE_CLIENT_SECRET = "configured-secret";
    const response = await serveLightGoogle(new Request("https://www.whitegloveitineraries.com/api/account/google/start"));
    assert.ok(response);
    assert.equal(response.status, 307);
    const location = new URL(response.headers.get("location") ?? "");
    assert.equal(location.origin, "https://accounts.google.com");
    assert.equal(location.searchParams.get("redirect_uri"), "https://www.whitegloveitineraries.com/api/account/google/callback");
    assert.equal(location.searchParams.get("client_id"), "configured-client.apps.googleusercontent.com");
  });
});
