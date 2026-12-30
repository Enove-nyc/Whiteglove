import assert from "node:assert/strict";
import test from "node:test";
import { previewCommandAllowed, previewPathAllowed } from "../lib/preview-store-guard";

test("preview guard allows only preview keys", () => {
  assert.equal(previewCommandAllowed(["GET", "preview:trip"]), true);
  assert.equal(previewCommandAllowed(["SET", "preview:trip", "1"]), true);
  assert.equal(previewCommandAllowed(["GET", "white-glove:account:a"]), false);
  assert.equal(previewCommandAllowed(["DEL", "preview:a", "prod:b"]), false);
  assert.equal(previewCommandAllowed(["SCAN", "0"]), false);
  assert.equal(previewCommandAllowed(["SCAN", "0", "MATCH", "preview:*"]), true);
  assert.equal(previewCommandAllowed(["FLUSHALL"]), false);
  assert.equal(previewCommandAllowed(["KEYS", "*"]), false);
});

test("preview path guard fails closed", () => {
  assert.equal(previewPathAllowed("/get/preview%3Atrip"), true);
  assert.equal(previewPathAllowed("/get/account"), false);
  assert.equal(previewPathAllowed("/pipeline"), false);
});
