import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { NextRequest } from "next/server";
import { keepAlive } from "@/lib/keep-alive";
import { POST as contactPost } from "@/app/api/contact/route";

/**
 * Background sends must survive the response on Cloudflare Workers.
 *
 * The contact-form notification was started with `void sendContactMessage()`
 * and never awaited. The Worker cancels such promises once the response is
 * sent, so Resend never got the POST. keepAlive hands the work to the
 * request's ctx.waitUntil instead.
 */

const CF_CONTEXT = Symbol.for("__cloudflare-context__");

function fakeWorker(t: TestContext) {
  const kept: Promise<unknown>[] = [];
  const g = globalThis as Record<symbol, unknown>;
  const before = g[CF_CONTEXT];
  g[CF_CONTEXT] = { env: {}, cf: undefined, ctx: { waitUntil: (p: Promise<unknown>) => kept.push(p) } };
  t.after(() => {
    if (before === undefined) delete g[CF_CONTEXT];
    else g[CF_CONTEXT] = before;
  });
  return kept;
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise((r) => setTimeout(r, 10));

test("on the Worker, keepAlive registers the work with ctx.waitUntil and does not hold the caller", async (t) => {
  const kept = fakeWorker(t);
  const work = deferred();
  let finished = false;
  void work.promise.then(() => (finished = true));

  await keepAlive(work.promise);
  assert.equal(kept.length, 1, "the work was not handed to ctx.waitUntil");
  assert.equal(finished, false, "keepAlive waited for the work on the Worker");

  work.resolve();
  await Promise.all(kept);
  assert.equal(finished, true);
});

test("on the Worker, a rejected send does not reject what waitUntil holds", async (t) => {
  const kept = fakeWorker(t);
  const error = t.mock.method(console, "error", () => {});
  await keepAlive(Promise.reject(new Error("resend down")));
  assert.equal(kept.length, 1);
  await Promise.all(kept); // would reject if the failure leaked
  assert.ok(error.mock.callCount() >= 1);
});

test("outside a Worker, keepAlive waits for the work and swallows its failure", async (t) => {
  t.mock.method(console, "error", () => {});
  let finished = false;
  await keepAlive(tick().then(() => (finished = true)));
  assert.equal(finished, true);
  await keepAlive(Promise.reject(new Error("nope")));
  await keepAlive(() => {
    throw new Error("sync throw");
  });
});

/** An Upstash stand-in that stores contact messages, so the saved-first path runs. */
function fakeUpstash(t: TestContext) {
  const store = new Map<string, string>();
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    if (url.startsWith("https://api.resend.com/")) {
      await tick();
      return Response.json({ id: "email_test" });
    }
    if (url.startsWith("https://redis.example.com/")) {
      const path = url.slice("https://redis.example.com/".length);
      const [command, rawKey] = path.split("/");
      const key = decodeURIComponent(rawKey ?? "");
      if (command === "get") return Response.json({ result: store.get(key) ?? null });
      if (command === "set") {
        const body = typeof init?.body === "string" ? init.body : decodeURIComponent(path.split("/").slice(2).join("/"));
        store.set(key, body);
        return Response.json({ result: "OK" });
      }
      if (command === "incr") return Response.json({ result: 1 });
      return Response.json({ result: null });
    }
    return Response.json({}, { status: 404 });
  });
  return { calls, store };
}

function setEnv(t: TestContext, settings: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(settings)) {
    const original = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
  }
}

const contactRequest = (subject: string) =>
  new NextRequest("https://www.whitegloveitineraries.com/api/contact", {
    method: "POST",
    headers: { "content-type": "application/json", host: "www.whitegloveitineraries.com" },
    body: JSON.stringify({ name: "Test Person", email: "test@example.com", subject, message: "Hello, this is a test." }),
  });

test("contact form: once saved, the notification email is kept alive by ctx.waitUntil and the visitor gets ok", async (t) => {
  setEnv(t, {
    UPSTASH_REDIS_REST_URL: "https://redis.example.com",
    UPSTASH_REDIS_REST_TOKEN: "test-local-only",
    RESEND_API_KEY: "re_test_local_only",
    ITINERARIES_RESEND_API_KEY: undefined,
  });
  const kept = fakeWorker(t);
  const { calls, store } = fakeUpstash(t);

  const res = await contactPost(contactRequest("[TEST] keepAlive"));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });

  // The email send and the Trello card are both registered with the runtime.
  assert.ok(kept.length >= 1, "nothing was registered with ctx.waitUntil");
  await Promise.all(kept);
  assert.ok([...store.values()].some((v) => v.includes("[TEST] keepAlive")), "the message was not saved, so this was not the saved-first path");
  const resend = calls.filter((u) => u.startsWith("https://api.resend.com/"));
  assert.equal(resend.length, 1, "the contact notification was not posted to Resend");
  // And the outcome is written to the shared email log.
  assert.ok(calls.some((u) => decodeURIComponent(u).includes("white-glove:email-log")), "email-log was not written");
});

test("contact form: a failed notification email still returns ok and is recorded in white-glove:email-log", async (t) => {
  setEnv(t, {
    UPSTASH_REDIS_REST_URL: "https://redis.example.com",
    UPSTASH_REDIS_REST_TOKEN: "test-local-only",
    RESEND_API_KEY: "re_test_local_only",
    ITINERARIES_RESEND_API_KEY: undefined,
  });
  const kept = fakeWorker(t);
  t.mock.method(console, "error", () => {});
  const store = new Map<string, string>();
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith("https://api.resend.com/")) return new Response("upstream unavailable", { status: 502 });
    if (url.startsWith("https://redis.example.com/")) {
      const path = url.slice("https://redis.example.com/".length);
      const [command, rawKey] = path.split("/");
      const key = decodeURIComponent(rawKey ?? "");
      if (command === "get") return Response.json({ result: store.get(key) ?? null });
      if (command === "set") {
        const body = typeof init?.body === "string" ? init.body : decodeURIComponent(path.split("/").slice(2).join("/"));
        store.set(key, body);
        return Response.json({ result: "OK" });
      }
      return Response.json({ result: 1 });
    }
    return Response.json({}, { status: 404 });
  });

  const res = await contactPost(contactRequest("[TEST] keepAlive failure"));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  await Promise.all(kept);

  const log = [...store.entries()].find(([key]) => key === "white-glove:email-log")?.[1] ?? "";
  assert.match(decodeURIComponent(log), /"kind":"contact form"/);
  assert.match(decodeURIComponent(log), /"ok":false/);
});
