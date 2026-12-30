import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import { withRegionalCache } from "@opennextjs/cloudflare/overrides/incremental-cache/regional-cache";
import d1NextTagCache from "@opennextjs/cloudflare/overrides/tag-cache/d1-next-tag-cache";
import memoryQueue from "@opennextjs/cloudflare/overrides/queue/memory-queue";

/**
 * How the site runs on Cloudflare Workers (wrangler.jsonc).
 *
 * THE CACHE IS KEPT, NOT DROPPED. The site's settings and content reads are
 * cached by tag and refreshed when the admin saves (lib/cache-tags.ts —
 * AGENTS.md, "Database cost changes"). Pages and data are cached in R2; the
 * tags that expire them live in D1, so a save in the admin still refreshes
 * what visitors see straight away, and an unchanged page costs no database
 * read at all.
 *
 * A PRERENDERED PAGE IS ANSWERED BEFORE NEXT STARTS (free plan, 10 ms of CPU).
 * With cache interception on, a page that is already in the cache is served
 * from it by the Worker's own routing layer, without loading and starting the
 * Next server (about 25 ms of CPU on a cold Worker, against a few ms for the
 * cache read). The regional cache keeps the page in Cloudflare's Cache API in
 * the data centre that served it, so most requests do not wait for R2 either.
 * Both are free. A page the admin saves is still refreshed straight away: the
 * tag cache in D1 is still asked on every hit.
 *
 * A non-production Workers Builds preview sets WG_ISOLATED_PREVIEW
 * (scripts/cloudflare-build.mjs). The preview binds its own R2 bucket
 * (NEXT_INC_CACHE_R2_BUCKET → whiteglove-cache-preview), never the production
 * cache or the production D1 tag database. Cache interception still serves a
 * page already in that preview bucket without starting Next. The production
 * build never sets the flag, so this file's R2 and D1 cache stays what a real
 * deploy uses.
 */
const incremental = {
  enableCacheInterception: true,
  incrementalCache: withRegionalCache(r2IncrementalCache, { mode: "long-lived" }),
  queue: memoryQueue,
};

export default defineCloudflareConfig(process.env.WG_ISOLATED_PREVIEW === "1" ? incremental : {
  ...incremental,
  tagCache: d1NextTagCache,
});
