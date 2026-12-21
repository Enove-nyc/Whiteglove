import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { sharedDisplayName, viewerIsOwner, withoutTravelerContact } from "@/lib/public-share-identity";

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

describe("public share and print pages never hand out a person's email", () => {
  it("shows the display name, never an email", () => {
    assert.equal(sharedDisplayName("Dina Cohen"), "Dina Cohen");
    assert.equal(sharedDisplayName("  "), "the trip owner");
    assert.equal(sharedDisplayName(undefined), "the trip owner");
    assert.equal(sharedDisplayName("owner@example.com"), "the trip owner");
    for (const v of [sharedDisplayName(null), sharedDisplayName("owner@example.com")]) assert.doesNotMatch(v, EMAIL);
  });

  it("tells the comments panel whether the viewer is the owner, as a boolean", () => {
    assert.equal(viewerIsOwner(null, "owner@example.com"), false);
    assert.equal(viewerIsOwner(undefined, "owner@example.com"), false);
    assert.equal(viewerIsOwner("", ""), false);
    assert.equal(viewerIsOwner("guest@example.com", "owner@example.com"), false);
    assert.equal(viewerIsOwner("Owner@Example.com", "owner@example.com"), true);
  });

  it("drops every traveler email and phone", () => {
    const itin = { title: "T", travelers: [{ id: "a", name: "A", email: "a@example.com", phone: "1" }, { id: "b", name: "B" }] };
    const out = withoutTravelerContact(itin);
    assert.deepEqual(out.travelers, [{ id: "a", name: "A" }, { id: "b", name: "B" }]);
    assert.equal(out.title, "T");
    assert.doesNotMatch(JSON.stringify(out), EMAIL);
  });

  it("share page passes a boolean to the comments panel, never an email", () => {
    const page = readFileSync("app/i/[shareId]/page.tsx", "utf8");
    assert.doesNotMatch(page, /owner=\{shared\.ownerEmail\}/);
    assert.doesNotMatch(page, /commentOwnerForViewer/);
    assert.doesNotMatch(page, /shared\.ownerName \|\| shared\.ownerEmail/);
    assert.match(page, /viewerIsOwner=\{isOwner\}/);
    assert.match(page, /sharedDisplayName\(shared\.ownerName\)/);
    assert.match(page, /withoutTravelerContact/);
  });

  it("print page never falls back to the owner's email and strips traveler contact", () => {
    const page = readFileSync("app/i/[shareId]/print/page.tsx", "utf8");
    assert.doesNotMatch(page, /shared\.ownerName \|\| shared\.ownerEmail/);
    assert.match(page, /sharedDisplayName\(shared\.ownerName\)/);
    assert.match(page, /withoutTravelerContact/);
  });

  it("the comments panel takes a boolean owner flag", () => {
    const src = readFileSync("components/TripComments.tsx", "utf8");
    assert.match(src, /viewerIsOwner: boolean;/);
    assert.doesNotMatch(src, /\bowner: string;/);
  });
});
