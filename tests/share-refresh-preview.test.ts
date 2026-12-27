import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { refreshShareCopies } from "../lib/share-refresh";

describe("share rebuild on save", () => {
  it("rebuilds the same-origin share when the preview has no self binding", async () => {
    const previousFetch = globalThis.fetch;
    const holder = globalThis as { __wgiWorkerEnv?: unknown; __wgiRequestOrigin?: string };
    const previousEnv = holder.__wgiWorkerEnv;
    const previousOrigin = holder.__wgiRequestOrigin;
    const calls: string[] = [];
    process.env.UPSTASH_REDIS_REST_URL = "https://redis.test";
    process.env.UPSTASH_REDIS_REST_TOKEN = "token";
    holder.__wgiWorkerEnv = {};
    holder.__wgiRequestOrigin = "https://ccf945e2-whiteglove.whitegloveitineraries.workers.dev";
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/pipeline")) {
        const variants = [
          { url: "https://www.whitegloveitineraries.com/i/crJefXAdchrkk0dT11wO", userAgent: "Mozilla/5.0", acceptLanguage: "", cookie: "" },
          { url: "https://ccf945e2-whiteglove.whitegloveitineraries.workers.dev/i/crJefXAdchrkk0dT11wO", userAgent: "curl/8.14.1", acceptLanguage: "", cookie: "" },
        ];
        return Response.json([{ result: JSON.stringify(variants) }]);
      }
      calls.push(url + " " + (init?.method ?? "GET"));
      return new Response("ok", { status: 200 });
    }) as typeof fetch;
    try {
      await refreshShareCopies("crJefXAdchrkk0dT11wO");
      assert.deepEqual(calls, ["https://ccf945e2-whiteglove.whitegloveitineraries.workers.dev/i/crJefXAdchrkk0dT11wO GET"]);
    } finally {
      globalThis.fetch = previousFetch;
      holder.__wgiWorkerEnv = previousEnv;
      holder.__wgiRequestOrigin = previousOrigin;
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
    }
  });
});
