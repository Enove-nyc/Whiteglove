import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { signToken } from "@/lib/identity-crypto";
import { createAccountSession } from "@/lib/account-session";
import { handlePlacesSearch, handleQuickAddParse, mapNominatim, aiEligible } from "@/lib/quick-add-routes";
import { resetLocalLimits, limitsOver, memoryLimitsStore, QuickAddLimits, TRAVELER_PER_MINUTE, TRAVELER_PER_DAY, GLOBAL_PER_DAY } from "@/lib/quick-add-limits";

// App 2.1.0 AI quick add, server side (server-spec-quick-add.md): the two routes,
// who may call them, the 18+/region rule, the limits and the Nominatim policy.

const realFetch = globalThis.fetch;
const savedEnv = { ...process.env };

type Call = { url: string; init?: RequestInit };
let calls: Call[] = [];
let gemini: () => Response | Promise<Response> = () => geminiAnswer({ title: "Colosseum", type: "sight", date: "2027-03-01", startTime: "18:00", endTime: "", placeQuery: "Colosseum Rome", notes: "" });
let nominatim: () => Response | Promise<Response> = () => Response.json([{ name: "Le Train Bleu", display_name: "Le Train Bleu, Gare de Lyon, Paris, France", lat: "48.8448", lon: "2.3740" }]);

function geminiAnswer(item: unknown) {
  return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(item) }] } }] });
}

const family = { group: "g1", member: "m1", owner: "owner@example.com", trip: "trip1", traveler: "tv1", tshare: "doorAAAAbbbb", share: "tripshare1234", via: "code", cv: "1" };
const store: Record<string, unknown> = {};

function hashFlat(o: Record<string, string>) { return Object.entries(o).flat(); }

beforeEach(() => {
  calls = [];
  resetLocalLimits();
  process.env.WGI_TRAVELER_CODES = "1";
  process.env.GEMINI_API_KEY = "unit-test-key";
  process.env.UPSTASH_REDIS_REST_URL = "https://upstash.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "unit";
  process.env.WGI_IDENTITY_SECRET = "unit-identity-secret";
  process.env.WHITE_GLOVE_SESSION_SECRET = "unit-session-secret";
  for (const k of Object.keys(store)) delete store[k];
  store["fam:f1"] = hashFlat(family);
  store["member:g1:m1"] = JSON.stringify({ id: "m1", status: "active", cv: 1, role: "traveler" });
  store["share:othershare99"] = JSON.stringify({ ownerEmail: "someone@example.com" });
  store["share:tripshare1234"] = JSON.stringify({ ownerEmail: "owner@example.com" });
  store["tshare:inviteDoor55"] = JSON.stringify({ ownerEmail: "owner@example.com", tripId: "trip1", travelerId: "tv1", invitedEmail: "guest@example.com" });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, init });
    if (url.startsWith("https://upstash.test/pipeline")) {
      const cmds = JSON.parse(String(init?.body)) as string[][];
      return Response.json(cmds.map((c) => {
        if (c[0] === "HGETALL") return { result: store["fam:" + c[1].split(":").pop()] ?? [] };
        if (c[0] === "HGET") return { result: store["member:" + c[1].split(":").pop() + ":" + c[2]] ?? null };
        if (c[0] === "GET" && c[1].startsWith("white-glove:itinerary-share:")) return { result: store["share:" + c[1].split(":").pop()] ?? null };
        if (c[0] === "GET" && c[1].startsWith("white-glove:traveler-share:")) return { result: store["tshare:" + c[1].split(":").pop()] ?? null };
        return { result: null };
      }));
    }
    if (url.includes("generativelanguage.googleapis.com")) return gemini();
    if (url.includes("nominatim.openstreetmap.org")) return nominatim();
    throw new Error("unexpected fetch " + url);
  }) as typeof fetch;
  (globalThis as unknown as { caches?: unknown }).caches = undefined;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of ["WGI_TRAVELER_CODES", "GEMINI_API_KEY", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "WGI_IDENTITY_SECRET", "WHITE_GLOVE_SESSION_SECRET"]) {
    if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k];
  }
});

const token = (over: Record<string, unknown> = {}) => signToken("wgia1", { f: "f1", g: "g1", m: "m1", e: Math.floor(Date.now() / 1000) + 600, ...over });

let n = 0;
const body = (over: Record<string, unknown> = {}) => ({
  text: "Add Colosseum Monday 6pm", trip: "doorAAAAbbbb", start: "2027-03-01", end: "2027-03-07", today: "2027-03-01", timeZone: "Europe/Rome", locale: "en",
  eligibility: { ageConfirmed18: true, deviceRegion: "US", simCountry: "US" }, ...over,
});
async function parse(b: unknown, headers: Record<string, string> = {}, country = "US") {
  const req = new Request("https://www.whitegloveitineraries.com/api/quick-add/parse", {
    method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + (await token()), ...headers }, body: typeof b === "string" ? b : JSON.stringify(b),
  });
  (req as Request & { cf?: unknown }).cf = { country };
  const res = await handleQuickAddParse(req);
  return { status: res.status, data: (await res.json()) as Record<string, unknown>, headers: res.headers };
}

describe("POST /api/quick-add/parse", () => {
  it("reads a note with Gemini and answers in the spec's shape", async () => {
    const r = await parse(body());
    assert.equal(r.status, 200);
    assert.deepEqual(r.data, { item: { title: "Colosseum", type: "sight", date: "2027-03-01", startTime: "18:00", endTime: "", placeQuery: "Colosseum Rome", notes: "" }, engine: "gemini", model: "gemini-3.5-flash-lite" });
    assert.equal(r.headers.get("cache-control"), "no-store");
    const call = calls.find((c) => c.url.includes("generativelanguage"))!;
    assert.match(call.url, /models\/gemini-3\.5-flash-lite:generateContent$/);
    assert.equal((call.init!.headers as Record<string, string>)["x-goog-api-key"], "unit-test-key");
    const sent = JSON.parse(String(call.init!.body));
    assert.equal(sent.generationConfig.responseMimeType, "application/json");
    assert.match(sent.contents[0].parts[0].text, /Trip days: 2027-03-01 to 2027-03-07/);
    assert.match(sent.contents[0].parts[0].text, /Note: "Add Colosseum Monday 6pm"/);
  });

  it("drops what the model got wrong: bad type, date outside the trip, end before start", async () => {
    gemini = () => geminiAnswer({ title: "Dinner", type: "party", date: "2027-04-01", startTime: "20:00", endTime: "19:00", placeQuery: "x", notes: "" });
    const r = await parse(body());
    gemini = () => geminiAnswer({ title: "Colosseum", type: "sight", date: "2027-03-01", startTime: "18:00", endTime: "", placeQuery: "Colosseum Rome", notes: "" });
    assert.equal(r.status, 200);
    const item = r.data.item as Record<string, string>;
    assert.equal(item.type, "sight");
    assert.equal(item.date, "");
    assert.equal(item.endTime, "");
  });

  it("answers 422 when the model gives no title or no JSON", async () => {
    gemini = () => geminiAnswer({ title: "", type: "sight" });
    assert.equal((await parse(body())).status, 422);
    gemini = () => Response.json({ candidates: [{ content: { parts: [{ text: "sorry" }] } }] });
    const r = await parse(body());
    gemini = () => geminiAnswer({ title: "Colosseum", type: "sight", date: "", startTime: "", endTime: "", placeQuery: "", notes: "" });
    assert.equal(r.status, 422);
    assert.equal(r.data.error, "cannot_parse");
  });

  it("passes Gemini's 429 on as quota_exceeded with its retry delay, and other errors as 502", async () => {
    gemini = () => Response.json({ error: { status: "RESOURCE_EXHAUSTED", details: [{ retryDelay: "23s" }] } }, { status: 429 });
    const r = await parse(body());
    assert.equal(r.status, 429);
    assert.equal(r.data.error, "quota_exceeded");
    assert.equal(r.headers.get("retry-after"), "23");
    gemini = () => new Response("boom", { status: 503 });
    const e = await parse(body());
    gemini = () => geminiAnswer({ title: "Colosseum" });
    assert.equal(e.status, 502);
    assert.equal(e.data.error, "upstream_failed");
  });

  it("answers 504 when Gemini takes longer than 10 s", async () => {
    gemini = () => { const e = new Error("aborted"); e.name = "AbortError"; throw e; };
    const r = await parse(body());
    gemini = () => geminiAnswer({ title: "Colosseum" });
    assert.equal(r.status, 504);
    assert.equal(r.data.error, "upstream_timeout");
  });

  it("checks the request: 400 for bad fields, 413 over 300 characters", async () => {
    assert.equal((await parse("not json")).status, 400);
    assert.equal((await parse(body({ start: "2027-02-30" }))).data.error, "bad_request");
    assert.equal((await parse(body({ timeZone: "Mars/Base" }))).status, 400);
    assert.equal((await parse(body({ locale: "fr" }))).status, 400);
    assert.equal((await parse(body({ text: "  " }))).status, 400);
    const long = await parse(body({ text: "a".repeat(301) }));
    assert.equal(long.status, 413);
    assert.equal(long.data.error, "too_long");
  });

  it("needs the traveler's session, and the session must be on this trip", async () => {
    const none = await parse(body(), { authorization: "" });
    assert.equal(none.status, 401);
    assert.equal(none.data.error, "unauthorized");
    const expired = await parse(body(), { authorization: "Bearer " + (await token({ e: 1 })) });
    assert.equal(expired.status, 401);
    const other = await parse(body({ trip: "othershare99" }));
    assert.equal(other.status, 403);
    assert.equal(other.data.error, "forbidden");
    assert.equal((await parse(body({ trip: "tripshare1234" }))).status, 200);
  });

  it("accepts the website account cookie of the trip's organizer, but not of someone else", async () => {
    const ok = await parse(body({ trip: "tripshare1234" }), { authorization: "", cookie: "white_glove_account=" + createAccountSession("owner@example.com") });
    assert.equal(ok.status, 200);
    const no = await parse(body({ trip: "tripshare1234" }), { authorization: "", cookie: "white_glove_account=" + createAccountSession("stranger@example.com") });
    assert.equal(no.status, 403);
    const invited = await parse(body({ trip: "inviteDoor55" }), { authorization: "", cookie: "white_glove_account=" + createAccountSession("guest@example.com") });
    assert.equal(invited.status, 200);
  });

  it("refuses a browser request from another site", async () => {
    const r = await parse(body(), { authorization: "", origin: "https://evil.example", host: "www.whitegloveitineraries.com" });
    assert.equal(r.status, 403);
  });

  it("applies the 18+ and region rule, with the IP country, and fails closed", async () => {
    assert.equal((await parse(body({ eligibility: { ageConfirmed18: false, deviceRegion: "US" } }))).data.error, "not_eligible");
    assert.equal((await parse(body({ eligibility: undefined }))).status, 403);
    assert.equal((await parse(body({ eligibility: { ageConfirmed18: true, deviceRegion: "DE" } }))).status, 403);
    assert.equal((await parse(body(), {}, "FR")).status, 403);
    assert.equal((await parse(body(), {}, "GB")).status, 403);
    assert.equal((await parse(body({ eligibility: { ageConfirmed18: true } }), {}, "XX")).status, 403);
    assert.equal((await parse(body({ eligibility: { ageConfirmed18: true } }), {}, "IL")).status, 200);
    assert.equal(aiEligible({ ageConfirmed18: true, deviceRegion: "us" }, "T1"), true);
  });

  it("answers 501 not_enabled when no Gemini key is set", async () => {
    delete process.env.GEMINI_API_KEY;
    const r = await parse(body());
    assert.equal(r.status, 501);
    assert.equal(r.data.error, "not_enabled");
  });
});

describe("quick-add limits", () => {
  it("allows 10 AI reads a minute per traveler, then 429 rate_limited with Retry-After", async () => {
    store["fam:f1"] = hashFlat({ ...family, member: "limit" + ++n });
    store["member:g1:" + "limit" + n] = JSON.stringify({ id: "limit" + n, status: "active", cv: 1, role: "traveler" });
    const auth = { authorization: "Bearer " + (await token({ m: "limit" + n })) };
    store["fam:f1"] = hashFlat({ ...family, member: "limit" + n });
    let last = { status: 0, data: {} as Record<string, unknown>, headers: new Headers() };
    for (let i = 0; i < TRAVELER_PER_MINUTE; i++) assert.equal((await parse(body(), auth)).status, 200, "read " + i);
    last = await parse(body(), auth);
    assert.equal(last.status, 429);
    assert.equal(last.data.error, "rate_limited");
    assert.ok(Number(last.headers.get("retry-after")) >= 1);
  });

  it("counts per traveler, per day, and globally, without KV", () => {
    const rules = limitsOver(memoryLimitsStore());
    const t0 = Date.UTC(2027, 2, 1, 18, 0, 0);
    for (let i = 0; i < TRAVELER_PER_DAY; i++) {
      const r = rules.aiRead("a", t0 + i * 61_000);
      assert.equal(r.ok, true, "day read " + i);
    }
    const over = rules.aiRead("a", t0 + TRAVELER_PER_DAY * 61_000);
    assert.equal(over.ok, false);
    assert.equal(!over.ok && over.scope, "traveler");
    assert.equal(rules.aiRead("b", t0 + TRAVELER_PER_DAY * 61_000).ok, true);
    const g = limitsOver(memoryLimitsStore());
    let allowed = 0;
    for (let i = 0; i < GLOBAL_PER_DAY + 5; i++) if (g.aiRead("u" + i, t0 + i * 61_000).ok) allowed++;
    assert.equal(allowed, GLOBAL_PER_DAY);
  });

  it("lets one Nominatim request through per second, in total", () => {
    const rules = limitsOver(memoryLimitsStore());
    assert.equal(rules.nominatimSlot(1000).ok, true);
    assert.equal(rules.nominatimSlot(1500).ok, false);
    assert.equal(rules.nominatimSlot(2000).ok, true);
  });

  it("the Durable Object keeps the same counts in its SQLite storage", async () => {
    const rows = new Map<string, { n: number; reset_at: number }>();
    const sql = {
      exec(q: string, ...b: unknown[]) {
        if (q.startsWith("INSERT") && q.includes("CASE")) {
          const [k, reset, now] = b as [string, number, number];
          const row = rows.get(k);
          if (!row) rows.set(k, { n: 1, reset_at: reset });
          else if (row.reset_at <= now) rows.set(k, { n: 1, reset_at: reset });
          else row.n += 1;
        } else if (q.startsWith("INSERT")) {
          rows.set(b[0] as string, { n: b[1] as number, reset_at: b[2] as number });
        }
        return {
          toArray: () => {
            if (q.startsWith("SELECT")) { const row = rows.get(b[0] as string); return row && row.reset_at > (b[1] as number) ? [{ n: row.n }] : []; }
            return [];
          },
        };
      },
    };
    const dob = new QuickAddLimits({ storage: { sql } });
    assert.deepEqual(await (await dob.fetch(new Request("https://x/nominatim"))).json(), { ok: true });
    assert.deepEqual(await (await dob.fetch(new Request("https://x/nominatim"))).json(), { ok: false, retryAfter: 1 });
    for (let i = 0; i < TRAVELER_PER_MINUTE; i++) assert.equal(((await (await dob.fetch(new Request("https://x/ai?t=z"))).json()) as { ok: boolean }).ok, true);
    assert.equal(((await (await dob.fetch(new Request("https://x/ai?t=z"))).json()) as { ok: boolean }).ok, false);
  });
});

describe("GET /api/places/search", () => {
  const get = async (qs: string, headers: Record<string, string> = { authorization: "" }) => {
    const h = { ...headers };
    if (h.authorization === "") h.authorization = "Bearer " + (await token());
    const res = await handlePlacesSearch(new Request("https://www.whitegloveitineraries.com/api/places/search?" + qs, { headers: h }));
    return { status: res.status, data: (await res.json()) as Record<string, unknown>, headers: res.headers };
  };

  it("returns up to 5 places with the OSM attribution, and identifies itself to Nominatim", async () => {
    const r = await get("q=Le%20Train%20Bleu%20" + ++n + "&lang=en&lat=48.8566&lng=2.3522");
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.results, [{ name: "Le Train Bleu", address: "Le Train Bleu, Gare de Lyon, Paris, France", lat: 48.8448, lng: 2.374 }]);
    assert.equal(r.data.attribution, "© OpenStreetMap contributors");
    const call = calls.find((c) => c.url.includes("nominatim"))!;
    const h = call.init!.headers as Record<string, string>;
    assert.equal(h["user-agent"], "WhiteGloveItineraries/2.1 (+https://whitegloveitineraries.com)");
    assert.equal(h.referer, "https://whitegloveitineraries.com/");
    const u = new URL(call.url);
    assert.equal(u.searchParams.get("format"), "jsonv2");
    assert.equal(u.searchParams.get("limit"), "5");
    assert.equal(u.searchParams.get("accept-language"), "en");
    assert.equal(u.searchParams.get("viewbox"), "1.8522,49.3566,2.8522,48.3566");
    assert.equal(u.searchParams.get("bounded"), "0");
  });

  it("is for any signed-in traveler, and refuses signed-out visitors", async () => {
    resetLocalLimits();
    const r = await get("q=paris", { authorization: "", cookie: "" });
    void r;
    const out = await handlePlacesSearch(new Request("https://www.whitegloveitineraries.com/api/places/search?q=paris"));
    assert.equal(out.status, 401);
    resetLocalLimits();
    const account = await handlePlacesSearch(new Request("https://www.whitegloveitineraries.com/api/places/search?q=lyon" + ++n, { headers: { cookie: "white_glove_account=" + createAccountSession("anyone@example.com") } }));
    assert.equal(account.status, 200);
  });

  it("checks q, lang and coordinates", async () => {
    assert.equal((await get("q=a")).status, 400);
    assert.equal((await get("q=" + "a".repeat(201))).status, 400);
    assert.equal((await get("q=paris&lang=fr")).status, 400);
    assert.equal((await get("q=paris&lat=200&lng=2")).status, 400);
    assert.equal((await get("q=paris&lat=48")).status, 400);
  });

  it("answers 429 when another place search went to Nominatim within the last second", async () => {
    const a = await get("q=first" + ++n);
    const b = await get("q=second" + ++n);
    assert.equal(a.status, 200);
    assert.equal(b.status, 429);
    assert.equal(b.data.error, "rate_limited");
  });

  it("serves a cached answer without calling Nominatim", async () => {
    const entries = new Map<string, Response>();
    (globalThis as unknown as { caches: unknown }).caches = { default: {
      match: async (k: Request) => { const hit = entries.get(k.url); return hit ? hit.clone() : undefined; },
      put: async (k: Request, v: Response) => { entries.set(k.url, v); },
    } };
    const q = "cached" + ++n;
    assert.equal((await get("q=" + q + "&lang=he")).status, 200);
    const before = calls.filter((c) => c.url.includes("nominatim")).length;
    const again = await get("q=" + q.toUpperCase() + "&lang=he");
    assert.equal(again.status, 200);
    assert.equal(again.headers.get("x-wgi-places-cache"), "hit");
    assert.equal(calls.filter((c) => c.url.includes("nominatim")).length, before);
    const stored = [...entries.values()][0];
    assert.equal(stored.headers.get("cache-control"), "public, max-age=604800");
  });

  it("maps hits: name falls back to the first part of the address, bad coordinates are dropped", () => {
    assert.deepEqual(mapNominatim([
      { display_name: "Cafe X, Rome", lat: "41.9", lon: "12.5" },
      { name: "Bad", lat: "999", lon: "0" },
      ...Array.from({ length: 6 }, (_, i) => ({ name: "P" + i, display_name: "P" + i, lat: "1", lon: "1" })),
    ]).map((p) => p.name), ["Cafe X", "P0", "P1", "P2", "P3"]);
  });

  it("answers 502 when Nominatim fails", async () => {
    nominatim = () => new Response("no", { status: 500 });
    await new Promise((r) => setTimeout(r, 1000));
    const r = await get("q=broken" + ++n);
    nominatim = () => Response.json([]);
    assert.equal(r.status, 502);
  });
});
