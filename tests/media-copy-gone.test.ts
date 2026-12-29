import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

test("a missing old host is treated as nothing left to move", () => {
  const route = readFileSync(new URL("../app/api/admin/media-copy/route.ts", import.meta.url), "utf8");
  assert.match(route, /list\?\.status === 404/);
  assert.match(route, /gone: true/);
  const panel = readFileSync(new URL("../components/admin/MoveFilesPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /nothing to move/);
});
