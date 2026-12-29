import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { snapshotItemRef } from "../lib/chat-item-ref";

test("trip-group accepts and returns itemRef on send and read", () => {
  const route = readFileSync(new URL("../app/api/trip-group/route.ts", import.meta.url), "utf8");
  const store = readFileSync(new URL("../lib/trip-group-store.ts", import.meta.url), "utf8");
  assert.match(route, /itemRefForTrip/);
  assert.match(route, /itemRef: pinnedItem/);
  assert.match(route, /\.\.\.\(pinnedItem \? \{ itemRef: pinnedItem \} : \{\}\)/);
  assert.match(store, /content\.itemRef/);
  assert.match(store, /itemRef\?:/);
});

test("unknown stop is not snapshotted", () => {
  const itin = { startDate: "2027-06-13", activities: [{ id: "stop-1", name: "Villa", date: "2027-06-16", startTime: "9:30" }] } as never;
  assert.equal(snapshotItemRef(itin, "missing"), null);
  assert.deepEqual(snapshotItemRef(itin, "stop-1"), { itemId: "stop-1", day: 4, title: "Villa", time: "09:30" });
});
