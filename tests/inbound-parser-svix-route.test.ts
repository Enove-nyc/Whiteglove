import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, test } from "node:test";
import Module from "node:module";
import path from "node:path";
import { NextRequest } from "next/server";

const loader = Module as unknown as { _resolveFilename: (request: string, ...rest: unknown[]) => string };
const resolveOriginal = loader._resolveFilename;
loader._resolveFilename = function (request: string, ...rest: unknown[]) {
  return request === "server-only" ? path.join(__dirname, "helpers", "empty-module.cjs") : resolveOriginal.call(this, request, ...rest);
};


const SECRET = `whsec_${randomBytes(24).toString("base64")}`;
const EML = readFileSync(new URL("./fixtures/inbound/confirmation.eml", import.meta.url), "utf8")
  .replace("@in.whitegloveitineraries.com", "@trips.whitegloveitineraries.com")
  .replace("Your stay at Lake Como is confirmed.", "Hotel: Lake Como");

function svix(body: string) {
  const id = "msg_test";
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const key = Buffer.from(SECRET.slice("whsec_".length), "base64");
  const sig = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest("base64");
  return { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${sig}` };
}

const saved: Record<string, string | undefined> = {};
const writes: string[] = [];
beforeEach(() => {
  for (const name of ["INBOUND_EMAIL_SECRET", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"]) saved[name] = process.env[name];
  process.env.INBOUND_EMAIL_SECRET = SECRET;
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  writes.length = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.body) writes.push(String(init.body));
    if (url.includes("/get/")) return Response.json({ result: JSON.stringify({ account: "dina@example.com" }) });
    return Response.json({ result: "OK" });
  }) as typeof fetch;
});
afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

async function post(body: string, headers: Record<string, string>) {
  const { POST } = await import("@/app/api/inbound/confirmation/route");
  const request = new NextRequest("https://www.whitegloveitineraries.com/api/inbound/confirmation", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body,
  });
  return POST(request);
}

test("a Svix-signed raw confirmation is parsed on the existing inbound route", async () => {
  const res = await post(EML, svix(EML));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { received: true });
  assert.ok(writes.some((body) => body.includes("Lake Como")), "parsed confirmation text should be queued");
});

test("a Svix-signed Resend payload with an embedded eml is parsed", async () => {
  const body = JSON.stringify({ type: "email.received", data: { raw: EML } });
  const res = await post(body, svix(body));
  assert.equal(res.status, 200);
  assert.ok(writes.some((item) => item.includes("Lake Como")));
});

test("an unsigned raw confirmation is refused before parsing", async () => {
  const res = await post(EML, {});
  assert.equal(res.status, 400);
  assert.equal(writes.length, 0);
});
