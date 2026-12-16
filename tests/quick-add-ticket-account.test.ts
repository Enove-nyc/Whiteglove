import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it, beforeEach } from "node:test";
import { removeTicketEverywhere } from "@/lib/quick-add/remove-ticket";
import { personalWalletScope } from "@/lib/personal-travel-wallet";

// Removing a quick-add item removes its ticket from the device and from the account copy (R2).

const deleted: string[] = [];
(globalThis as unknown as { indexedDB: unknown }).indexedDB = {
  open() {
    const req: Record<string, unknown> = {};
    setTimeout(() => {
      req.result = {
        transaction: () => {
          const tx: Record<string, unknown> = { objectStore: () => ({ delete: (id: string) => deleted.push(id) }) };
          setTimeout(() => (tx.oncomplete as () => void)?.(), 0);
          return tx;
        },
        close: () => {},
      };
      (req.onsuccess as () => void)?.();
    }, 0);
    return req;
  },
};

type Call = { url: string; method: string };
let calls: Call[] = [];
function stubFetch(handler: (url: string, method: string) => { status: number; body?: unknown }) {
  (globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: { method?: string }) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method });
    const r = handler(url, method);
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body ?? {} };
  };
}
const DOC = "0b8f3c2e-1111-4222-8333-444455556666";

describe("quick-add ticket removal reaches the account copy", () => {
  beforeEach(() => { calls = []; deleted.length = 0; });

  it("deletes the account copy, then the device copy, naming the door for a code holder", async () => {
    stubFetch((_url, method) => method === "DELETE" ? { status: 200, body: { ok: true } } : { status: 200, body: { available: true, signedIn: true, files: [] } });
    await removeTicketEverywhere(DOC, "trip-key", "door123");
    const scope = await personalWalletScope("trip-key");
    assert.equal(calls.length, 2);
    assert.equal(calls[0].method, "GET");
    assert.equal(calls[1].method, "DELETE");
    assert.ok(calls[1].url.includes(`scope=${scope}`));
    assert.ok(calls[1].url.includes(`id=${DOC}`));
    assert.ok(calls[1].url.includes("share=door123"));
    assert.deepEqual(deleted, [DOC]);
  });

  it("only removes the device copy when there is no account copy", async () => {
    stubFetch(() => ({ status: 200, body: { available: true, signedIn: false } }));
    await removeTicketEverywhere(DOC, "trip-key");
    assert.equal(calls.filter((c) => c.method === "DELETE").length, 0);
    assert.deepEqual(deleted, [DOC]);
  });

  it("fails, and keeps the device copy, when the account copy cannot be deleted", async () => {
    stubFetch((_url, method) => method === "DELETE" ? { status: 503 } : { status: 200, body: { available: true, signedIn: true } });
    await assert.rejects(removeTicketEverywhere(DOC, "trip-key"));
    assert.deepEqual(deleted, []);
  });

  it("fails when the account wallet cannot be reached", async () => {
    stubFetch(() => ({ status: 503 }));
    await assert.rejects(removeTicketEverywhere(DOC, "trip-key"));
    assert.deepEqual(deleted, []);
  });

  it("treats a ticket already gone from the account as removed", async () => {
    stubFetch((_url, method) => method === "DELETE" ? { status: 404 } : { status: 200, body: { available: true, signedIn: true } });
    await removeTicketEverywhere(DOC, "trip-key");
    assert.deepEqual(deleted, [DOC]);
  });

  it("the day list removes through the account-aware helper and passes the door", () => {
    const src = readFileSync("components/companion/QuickAdd.tsx", "utf8");
    assert.equal((src.match(/await removeTicketEverywhere\(/g) ?? []).length, 2);
    assert.match(readFileSync("components/companion/FamilyTripShell.tsx", "utf8"), /walletShare=\{quickAdd\.shareId\}/);
  });
});

describe("/i trip links keep the language", () => {
  it("every redirect out of /i/<share>/app carries ?lang=es or ?lang=he", () => {
    const src = readFileSync("app/i/[shareId]/app/page.tsx", "utf8");
    const redirects = src.split("\n").filter((line) => line.includes("redirect(") && !line.includes("sample"));
    for (const line of redirects) assert.match(line, /withKeptLang/, line.trim());
  });
});
