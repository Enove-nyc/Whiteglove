import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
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

describe("traveler profile", { skip: !available && "redis-server is not installed" }, () => {
  before(async () => {
    lb = await startLoopback();
    process.env.UPSTASH_REDIS_REST_URL = lb.url;
    process.env.UPSTASH_REDIS_REST_TOKEN = lb.token;
  });
  after(async () => { await lb?.stop(); });

  test("stores the profile for the account and signed-out reads are refused", async () => {
    const store = await import("../lib/traveler-profile-store");
    const saved = await store.writeTravelerProfile("owner@example.com", {
      name: "Dina",
      passportExpiry: "2028-04-01",
      loyalty: [{ id: "1", program: "El Al", number: "123" }],
    });
    assert.equal(saved.name, "Dina");
    assert.equal(saved.passportExpiry, "2028-04-01");
    assert.equal(saved.loyalty[0]?.number, "123");
    const read = await store.readTravelerProfile("owner@example.com");
    assert.equal(read.name, "Dina");
    const other = await store.readTravelerProfile("other@example.com");
    assert.equal(other.name, "");

    const route = await import("../app/api/account/traveler-profile/route");
    const res = await route.GET(new NextRequest("https://whitegloveitineraries.com/api/account/traveler-profile"));
    assert.equal(res.status, 401);
    const body = await res.text();
    assert.equal(body.includes("@"), false);
    assert.equal(body.includes("Dina"), false);
  });
});
