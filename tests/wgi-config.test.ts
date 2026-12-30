import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { applyWgiConfig, forgetWgiConfig, getWgiSetting } from "../lib/wgi-config";

describe("WGI_CONFIG getter", () => {
  beforeEach(() => forgetWgiConfig());

  it("reads a key from the JSON variable", () => {
    const env = { WGI_CONFIG: JSON.stringify({ MEDIA_STORE: "r2", WGI_TRAVELER_CODES: "1" }) };
    assert.equal(getWgiSetting("MEDIA_STORE", env), "r2");
    assert.equal(getWgiSetting("WGI_TRAVELER_CODES", env), "1");
  });

  it("falls back to the old individual variable when WGI_CONFIG is missing", () => {
    const env = { MEDIA_STORE: "r2", WGI_TRAVELER_CODES: "1" };
    assert.equal(getWgiSetting("MEDIA_STORE", env), "r2");
    assert.equal(getWgiSetting("WGI_TRAVELER_CODES", env), "1");
  });

  it("falls back to the individual variable when the JSON omits that key", () => {
    const env = { WGI_CONFIG: JSON.stringify({ MEDIA_STORE: "r2" }), WGI_TRAVELER_CODES: "1" };
    assert.equal(getWgiSetting("MEDIA_STORE", env), "r2");
    assert.equal(getWgiSetting("WGI_TRAVELER_CODES", env), "1");
  });

  it("falls back when the JSON is invalid", () => {
    const env = { WGI_CONFIG: "{not json", MEDIA_STORE: "r2" };
    assert.equal(getWgiSetting("MEDIA_STORE", env), "r2");
  });

  it("prefers the JSON value when both are present", () => {
    const env = { WGI_CONFIG: JSON.stringify({ MEDIA_STORE: "r2" }), MEDIA_STORE: "disk" };
    assert.equal(getWgiSetting("MEDIA_STORE", env), "r2");
  });

  it("copies JSON keys onto process.env only when the individual variable is absent", () => {
    const before = {
      config: process.env.WGI_CONFIG,
      media: process.env.MEDIA_STORE,
      codes: process.env.WGI_TRAVELER_CODES,
    };
    try {
      process.env.WGI_CONFIG = JSON.stringify({ MEDIA_STORE: "r2", WGI_TRAVELER_CODES: "1" });
      delete process.env.MEDIA_STORE;
      process.env.WGI_TRAVELER_CODES = "0";
      forgetWgiConfig();
      applyWgiConfig();
      assert.equal(process.env.MEDIA_STORE, "r2");
      assert.equal(process.env.WGI_TRAVELER_CODES, "0");
    } finally {
      if (before.config === undefined) delete process.env.WGI_CONFIG; else process.env.WGI_CONFIG = before.config;
      if (before.media === undefined) delete process.env.MEDIA_STORE; else process.env.MEDIA_STORE = before.media;
      if (before.codes === undefined) delete process.env.WGI_TRAVELER_CODES; else process.env.WGI_TRAVELER_CODES = before.codes;
      forgetWgiConfig();
    }
  });
});
