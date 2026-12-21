import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { tripChatInvite, tripChatOwned } from "@/lib/trip-chat-account-access";
import { getOwnedTripChatAccess, getSharedTraveler } from "@/lib/account-store";

/**
 * The chat access checks moved off lib/account-store.ts (CPU on a cold
 * isolate). They must decide exactly what getSharedTraveler and
 * getOwnedTripChatAccess decide, for every viewer.
 */
const store = new Map<string, string>();
const realFetch = globalThis.fetch;
beforeEach(() => {
  store.clear();
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "t";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = decodeURIComponent(new URL(url).pathname).split("/").filter(Boolean);
    let result: unknown = null;
    if (path[0] === "get") result = store.get(path.slice(1).join("/")) ?? null;
    else if (path[0] === "pipeline" || path[0] === "multi-exec") {
      const cmds = JSON.parse(String(init?.body ?? "[]")) as string[][];
      result = cmds.map((c) => ({ result: c[0].toLowerCase() === "get" ? store.get(c[1]) ?? null : null }));
    }
    return new Response(JSON.stringify({ result }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
});
afterEach(() => { globalThis.fetch = realFetch; });

const OWNER = "owner@example.com";
function seed(opts: { invitedEmail?: string; personal?: boolean; travelerEmail?: string; linkMatches?: boolean } = {}) {
  store.clear();
  const rec: Record<string, unknown> = { ownerEmail: OWNER, tripId: "trip1", travelerId: "t1" };
  if (opts.invitedEmail) rec.invitedEmail = opts.invitedEmail;
  if (opts.personal) rec.personal = true;
  store.set("white-glove:traveler-share:inviteinvite1", JSON.stringify(rec));
  store.set("white-glove:share:ownerowner01", JSON.stringify({ ownerEmail: OWNER }));
  const trip = {
    id: "trip1", name: "Trip", shareId: "ownerowner01",
    itinerary: { title: "Trip", days: [], flights: [], lodging: [], activities: [], travelers: [{ id: "t1", name: "Dina", ...(opts.travelerEmail ? { email: opts.travelerEmail } : {}) }, { id: "t2", name: "Moshe" }] },
    travelerShares: { t1: opts.linkMatches === false ? "otherother01" : "inviteinvite1" },
  };
  store.set("white-glove:account-data:" + OWNER, JSON.stringify({ route: [], favorites: [], trips: [trip], activeId: "trip1" }));
  store.set("white-glove:account:" + OWNER, JSON.stringify({ email: OWNER, name: "Owner" }));
}

const viewers = [undefined, null, "", OWNER, "Owner@Example.com ", "dina@example.com", "other@example.com"];

describe("trip chat account access matches lib/account-store", () => {
  const cases = [
    { invitedEmail: "dina@example.com", travelerEmail: "dina@example.com" },
    { invitedEmail: "dina@example.com", travelerEmail: "changed@example.com" },
    { personal: true },
    {},
    { travelerEmail: "dina@example.com" },
    { invitedEmail: "dina@example.com", travelerEmail: "dina@example.com", linkMatches: false },
  ];
  for (const c of cases) {
    it("invite " + JSON.stringify(c), async () => {
      seed(c);
      for (const v of viewers) {
        const a = await getSharedTraveler("inviteinvite1", v);
        const b = await tripChatInvite("inviteinvite1", v);
        if (!a) { assert.equal(b, null, String(v)); continue; }
        assert.ok(b, String(v));
        assert.equal(b!.ownerEmail, a.ownerEmail);
        assert.equal(b!.tripId, a.tripId);
        assert.equal(b!.traveler.name, a.traveler.name);
        assert.equal(Boolean(b!.privateInvite), Boolean(a.privateInvite));
      }
      assert.equal(await tripChatInvite("nosuchinvite", OWNER), await getSharedTraveler("nosuchinvite", OWNER));
    });
  }
  it("owned trip chat", async () => {
    seed({});
    for (const v of [OWNER, "owner@example.com ", "other@example.com", ""]) {
      assert.deepEqual(await tripChatOwned("ownerowner01", v), await getOwnedTripChatAccess("ownerowner01", v), v);
    }
    assert.equal(await tripChatOwned("missing", OWNER), null);
  });
  it("the chat access no longer loads lib/account-store", () => {
    assert.doesNotMatch(readFileSync("lib/trip-group-access.ts", "utf8"), /@\/lib\/account-store/);
    assert.doesNotMatch(readFileSync("lib/trip-chat-account-access.ts", "utf8"), /@\/lib\/account-store/);
  });
});
