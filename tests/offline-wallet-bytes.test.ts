import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fromStored, isStoredBytes, toStoredBytes } from "@/lib/idb-blob";
import { shouldWarmTrip } from "@/lib/offline-trip-warm";

/**
 * BUG-026: WebKit refuses a Blob in IndexedDB in some storage modes ("Error
 * preparing Blob/File data to be stored in object store"), so the wallet stores
 * bytes plus type and rebuilds the Blob on read.
 */
describe("wallet documents are stored as bytes (BUG-026)", () => {
  it("round-trips a PDF's bytes and type", async () => {
    const pdf = new Blob([new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55])], { type: "application/pdf" });
    const stored = await toStoredBytes(pdf);
    assert.ok(isStoredBytes(stored));
    assert.ok(stored.bytes instanceof ArrayBuffer, "an ArrayBuffer, which every IndexedDB accepts");
    assert.ok(!((stored as unknown) instanceof Blob));
    const back = fromStored(structuredClone(stored))!;
    assert.equal(back.type, "application/pdf");
    assert.deepEqual(new Uint8Array(await back.arrayBuffer()), new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]));
  });

  it("still reads a Blob saved by an earlier release", () => {
    const legacy = new Blob(["x"], { type: "image/png" });
    assert.equal(fromStored(legacy), legacy);
  });

  it("anything else reads as nothing", () => {
    assert.equal(fromStored(null), null);
    assert.equal(fromStored({ type: "application/pdf" }), null);
  });

  it("the save path reports failure instead of claiming success", async () => {
    const { readFileSync } = await import("node:fs");
    const store = readFileSync("lib/offline-trip-store.ts", "utf8");
    assert.match(store, /export async function saveDocumentOffline\(fileId: string, blob: Blob\): Promise<boolean>/);
    assert.match(store, /toStoredBytes\(blob\)/);
    const app = readFileSync("components/companion/CompanionApp.tsx", "utf8");
    assert.match(app, /if \(!await saveDocumentOffline\(fileId, blob\) \|\| !await readDocumentOffline\(fileId\)\) throw/);
    const personal = readFileSync("lib/personal-travel-wallet.ts", "utf8");
    assert.match(personal, /blob: await toStoredBytes\(document\.blob\)/);
  });
});

describe("trip warm-up only after an in-app navigation (BUG-006)", () => {
  const o = "https://www.whitegloveitineraries.com";
  it("asks when the trip was reached from /app by client navigation", () => {
    assert.equal(shouldWarmTrip("/i/12345678/app", `${o}/app?enter=1`, o), true);
    assert.equal(shouldWarmTrip("/t/tok_1/app", `${o}/app`, o), true);
  });
  it("does not ask when the trip page itself was the document (already cached)", () => {
    assert.equal(shouldWarmTrip("/i/12345678/app", `${o}/i/12345678/app`, o), false);
    assert.equal(shouldWarmTrip("/i/12345678/app", `${o}/i/12345678/app?screen=wallet`, o), false);
  });
  it("asks on the very first visit, when no worker controlled the page load", () => {
    assert.equal(shouldWarmTrip("/i/12345678/app", `${o}/i/12345678/app`, o, false), true);
  });
  it("never for a non-trip page", () => {
    assert.equal(shouldWarmTrip("/account", `${o}/app`, o, false), false);
    assert.equal(shouldWarmTrip("/account", `${o}/app`, o), false);
    assert.equal(shouldWarmTrip("/i/12345678/print", `${o}/app`, o), false);
  });
});
