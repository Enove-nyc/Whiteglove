import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, it } from "node:test";
import { getSharedTraveler as slimSharedTraveler, resolveCompanionShare as slimResolve } from "@/lib/companion-chat-access";
import { getSharedTraveler, resolveCompanionShare } from "@/lib/account-store";

/**
 * The companion chat lookup is a slim copy of getSharedTraveler.
 * It must allow or deny the same viewer for the same stored link.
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
function seed(opts: { invitedEmail?: string; personal?: boolean; travelerEmail?: string; linkMatches?: boolean; kind?: string } = {}) {
  store.clear();
  const rec: Record<string, unknown> = { ownerEmail: OWNER, tripId: "trip1", travelerId: "t1" };
  if (opts.invitedEmail) rec.invitedEmail = opts.invitedEmail;
  if (opts.personal) rec.personal = true;
  store.set("white-glove:traveler-share:inviteinvite1", JSON.stringify(rec));
  store.set("white-glove:share:ownerowner01", JSON.stringify({ ownerEmail: OWNER, ...(opts.kind ? { kind: opts.kind } : {}) }));
  const trip = {
    id: "trip1", name: "Trip", shareId: "ownerowner01",
    itinerary: { title: "Trip", days: [], flights: [], lodging: [], activities: [], travelers: [{ id: "t1", name: "Dina", ...(opts.travelerEmail ? { email: opts.travelerEmail } : {}) }, { id: "t2", name: "Moshe" }] },
    travelerShares: { t1: opts.linkMatches === false ? "otherother01" : "inviteinvite1" },
  };
  store.set("white-glove:account-data:" + OWNER, JSON.stringify({ route: [], favorites: [], trips: [trip], activeId: "trip1" }));
  store.set("white-glove:account:" + OWNER, JSON.stringify({ email: OWNER, name: "Owner" }));
}

const viewers = [undefined, null, "", OWNER, "Owner@Example.com ", "dina@example.com", "other@example.com"];

describe("companion chat access matches lib/account-store", () => {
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
        const full = await getSharedTraveler("inviteinvite1", v);
        const slim = await slimSharedTraveler("inviteinvite1", v);
        assert.equal(Boolean(slim), Boolean(full), String(v));
        if (!full || !slim) continue;
        assert.equal(slim.ownerEmail, full.ownerEmail);
        assert.equal(slim.traveler.id, full.traveler.id);
        assert.equal(slim.internalChatKey, full.internalChatKey);
        assert.equal(Boolean(slim.privateInvite), Boolean(full.privateInvite));
        const fullResolved = await resolveCompanionShare("inviteinvite1", v);
        const slimResolved = await slimResolve("inviteinvite1", v);
        assert.deepEqual(slimResolved, fullResolved, String(v));
      }
      assert.equal(await slimSharedTraveler("nosuchinvite", OWNER), await getSharedTraveler("nosuchinvite", OWNER));
    });
  }
  it("whole-trip and self shares", async () => {
    for (const kind of [undefined, "client", "self"]) {
      seed(kind ? { kind } : {});
      for (const v of viewers) {
        assert.deepEqual(await slimResolve("ownerowner01", v), await resolveCompanionShare("ownerowner01", v), String(kind) + " " + String(v));
      }
    }
  });
  it("the companion lookup does not import lib/account-store", () => {
    assert.doesNotMatch(readFileSync("lib/companion-chat-access.ts", "utf8"), /from "@\/lib\/account-store"/);
    assert.doesNotMatch(readFileSync("app/api/companion/chat/route.ts", "utf8"), /account-store/);
  });
});
