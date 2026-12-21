import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { commentOwnerForViewer, sharedDisplayName } from "@/lib/public-share-identity";

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

describe("public share and print pages never hand out the owner's email", () => {
  it("shows the display name, never an email", () => {
    assert.equal(sharedDisplayName("Dina Cohen"), "Dina Cohen");
    assert.equal(sharedDisplayName("  "), "the trip owner");
    assert.equal(sharedDisplayName(undefined), "the trip owner");
    assert.equal(sharedDisplayName("owner@example.com"), "the trip owner");
    for (const v of [sharedDisplayName(null), sharedDisplayName("owner@example.com")]) assert.doesNotMatch(v, EMAIL);
  });

  it("gives the comments panel the owner only when the owner is the viewer", () => {
    assert.equal(commentOwnerForViewer(null, "owner@example.com"), "");
    assert.equal(commentOwnerForViewer(undefined, "owner@example.com"), "");
    assert.equal(commentOwnerForViewer("guest@example.com", "owner@example.com"), "");
    assert.equal(commentOwnerForViewer("Owner@Example.com", "owner@example.com"), "owner@example.com");
  });

  it("share page passes no owner email to the client unless the owner is viewing", () => {
    const page = readFileSync("app/i/[shareId]/page.tsx", "utf8");
    assert.doesNotMatch(page, /owner=\{shared\.ownerEmail\}/);
    assert.doesNotMatch(page, /shared\.ownerName \|\| shared\.ownerEmail/);
    assert.match(page, /owner=\{commentOwnerForViewer\(viewerEmail, shared\.ownerEmail\)\}/);
    assert.match(page, /sharedDisplayName\(shared\.ownerName\)/);
  });

  it("print page never falls back to the owner's email for Shared by", () => {
    const page = readFileSync("app/i/[shareId]/print/page.tsx", "utf8");
    assert.doesNotMatch(page, /shared\.ownerName \|\| shared\.ownerEmail/);
    assert.match(page, /sharedDisplayName\(shared\.ownerName\)/);
  });
});
