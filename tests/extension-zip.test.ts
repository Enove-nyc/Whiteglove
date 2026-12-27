import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";

describe("save-booking extension download", () => {
  it("serves the zip at the path linked from the save-booking page", () => {
    const page = readFileSync("components/SaveBookingClient.tsx", "utf8");
    const match = page.match(/href="(\/save-booking\/[^"]+\.zip)"/);
    assert.ok(match, "save-booking page links to the extension zip");
    const linked = match[1];
    assert.equal(linked, "/save-booking/wgi-save-booking-mv3.zip");
    if (!existsSync("public" + linked)) execFileSync(process.execPath, ["scripts/write-extension-zip.mjs"]);
    assert.equal(existsSync("public" + linked), true);
    const zip = readFileSync("public" + linked);
    assert.equal(zip.subarray(0, 2).toString(), "PK");
  });
});
