import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { isLightTripRequest } from "../lib/light-trip-api";

const WWW = "https://www.whitegloveitineraries.com";

describe("companion chat on the light path", () => {
  it("answers GET and POST /api/companion/chat before Next", () => {
    assert.equal(isLightTripRequest(new Request(WWW + "/api/companion/chat?share=crJefXAdchrkk0dT11wO")), true);
    assert.equal(isLightTripRequest(new Request(WWW + "/api/companion/chat", { method: "POST" })), true);
    assert.equal(isLightTripRequest(new Request(WWW + "/api/companion/chat", { method: "PATCH" })), false);
    assert.equal(isLightTripRequest(new Request(WWW + "/api/companion/chat", { method: "DELETE" })), false);
  });

  it("reads the account cookie from the request instead of next/headers", () => {
    const route = readFileSync("app/api/companion/chat/route.ts", "utf8");
    assert.equal(route.includes("next/headers"), false);
    assert.match(route, /accountCookieFrom\(request\)/);
    assert.match(route, /That link is not active\./);
    assert.match(route, /itemRefForShare/);
    const light = readFileSync("lib/light-trip-api.ts", "utf8");
    assert.match(light, /path === "\/api\/companion\/chat"/);
    assert.match(light, /route\.GET/);
    assert.match(light, /route\.POST/);
  });
});
