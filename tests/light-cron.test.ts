import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { runLightCron, serveLightCron, whatIsDue } from "@/lib/light-cron";

function mockPipeline(results: unknown[], seen: unknown[][] = []) {
  const real = globalThis.fetch;
  globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    seen.push(JSON.parse(String(init?.body)));
    return new Response(JSON.stringify(results.map((result) => ({ result }))), { status: 200 });
  }) as typeof fetch;
  return () => { globalThis.fetch = real; };
}

test("one pipeline reads the departure index, backfill marker and both reminder queues", async () => {
  process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "t";
  const seen: unknown[][] = [];
  const restore = mockPipeline([0, "1", 0, 0], seen);
  try {
    assert.deepEqual(await whatIsDue(1_000_000), { leave: false, backfill: false, booking: false, travelers: false });
    assert.equal(seen.length, 1);
    assert.deepEqual(seen[0].map((c) => (c as string[])[0]), ["ZCOUNT", "GET", "ZCOUNT", "ZCOUNT"]);
    assert.equal((seen[0][0] as string[])[1], "white-glove:time-to-leave:index");
  } finally { restore(); }
});

test("idle run loads no job module and reports nothing due", async () => {
  const restore = mockPipeline([0, "1", 0, 0, "{\"due\":0,\"skipped\":0}"]);
  try {
    const r = await runLightCron(new Date(1_000_000));
    assert.deepEqual(r.timeToLeave, { due: 0, sent: 0, skipped: 0, failed: 0, deferred: 0, prepared: true });
    assert.equal(r.travelerReminders, 0);
    assert.equal(r.bookingReminders, 0);
  } finally { restore(); }
});

test("due flags: a flight in the window, an unfinished backfill, due reminders", async () => {
  let restore = mockPipeline([2, "1", 0, 0]);
  assert.equal((await whatIsDue(0))!.leave, true);
  restore();
  restore = mockPipeline([0, null, 0, 0]);
  assert.equal((await whatIsDue(0))!.backfill, true);
  restore();
  restore = mockPipeline([0, "1", 1, 3]);
  const d = (await whatIsDue(0))!;
  assert.equal(d.booking, true);
  assert.equal(d.travelers, true);
  restore();
});

test("the light cron endpoint keeps the CRON_SECRET rule", async () => {
  process.env.CRON_SECRET = "cron-test-secret";
  const no = await serveLightCron(new Request("https://www.whitegloveitineraries.com/api/cron/flight-status"));
  assert.equal(no.status, 401);
  const wrong = await serveLightCron(new Request("https://www.whitegloveitineraries.com/api/cron/flight-status", { headers: { authorization: "Bearer nope" } }));
  assert.equal(wrong.status, 401);
  const restore = mockPipeline([0, "1", 0, 0, "{\"due\":0,\"skipped\":0}"]);
  try {
    const ok = await serveLightCron(new Request("https://www.whitegloveitineraries.com/api/cron/flight-status", { headers: { authorization: "Bearer cron-test-secret" } }));
    assert.equal(ok.status, 200);
    assert.equal(((await ok.json()) as { light: boolean }).light, true);
  } finally { restore(); }
});

test("scheduled() runs the light cron itself instead of calling the Next route", () => {
  const src = readFileSync("cloudflare-entry.ts", "utf8");
  const scheduled = src.slice(src.indexOf("async scheduled("));
  assert.match(scheduled, /runLightCron/);
  assert.doesNotMatch(scheduled, /WORKER_SELF_REFERENCE/);
});

test("cron response reports prepared and the backfill marker, cursor and pending count", async () => {
  process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
  process.env.UPSTASH_REDIS_REST_TOKEN = "t";
  const real = globalThis.fetch;
  globalThis.fetch = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as string[][];
    const first = body[0]?.[0];
    if (first === "MGET") return new Response(JSON.stringify([{ result: [null, null, "12"] }]), { status: 200 });
    if (body.length === 3 && body[0]?.[1] === "white-glove:time-to-leave:backfill-done") {
      return new Response(JSON.stringify([{ result: null }, { result: "12" }, { result: JSON.stringify(["a", "b", "c"]) }]), { status: 200 });
    }
    const results = [1, null, 0, 0, JSON.stringify({ due: 1, skipped: 1 }), "12", JSON.stringify(["a", "b", "c"])];
    return new Response(JSON.stringify(results.map((result) => ({ result }))), { status: 200 });
  }) as typeof fetch;
  try {
    const r = await runLightCron(new Date(1_000_000));
    assert.equal((r.timeToLeave as { prepared?: boolean }).prepared, true);
    assert.equal((r.timeToLeave as { due?: number }).due, 1);
    assert.equal(r.backfill.marker, false);
    assert.equal(r.backfill.cursor, "12");
    assert.equal(r.backfill.pending, 3);
  } finally { globalThis.fetch = real; }
});

test("preview scheduled cron stays off when the preview flag is 0", () => {
  const src = readFileSync("cloudflare-entry.ts", "utf8");
  assert.match(src, /WGI_PREVIEW_SCHEDULED_CRON === "0"/);
  const deploy = readFileSync("scripts/preview-deploy-keep-wallet.mjs", "utf8");
  assert.match(deploy, /WGI_PREVIEW_SCHEDULED_CRON: "0"/);
});
