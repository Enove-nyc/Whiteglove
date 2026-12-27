import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createRequire } from "node:module";
import { serializeCookie } from "../lib/front-cookie";

const require = createRequire(import.meta.url);
const { ResponseCookies } = require("next/dist/compiled/@edge-runtime/cookies") as {
  ResponseCookies: new (headers: Headers) => { set(name: string, value: string, options: Record<string, unknown>): void };
};

function nextCookie(name: string, value: string, options: Record<string, unknown>): string {
  const headers = new Headers();
  new ResponseCookies(headers).set(name, value, options);
  return headers.getSetCookie()[0];
}

describe("front-layer login cookie", () => {
  it("matches the NextResponse account cookie attributes, order and format", () => {
    const options = { httpOnly: true, sameSite: "lax" as const, secure: true, path: "/", maxAge: 60 * 60 * 24 * 30 };
    const next = nextCookie("white_glove_account", "session-value", options);
    const front = serializeCookie("white_glove_account", "session-value", options);
    const strip = (line: string) => line.replace(/Expires=[^;]+/, "Expires=<date>");
    assert.equal(strip(front), strip(next));
    assert.match(front, /; Path=\/; Expires=[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT; Max-Age=2592000; Secure; HttpOnly; SameSite=lax$/);
    const nextExp = /Expires=([^;]+)/.exec(next)?.[1];
    const frontExp = /Expires=([^;]+)/.exec(front)?.[1];
    assert.ok(nextExp && frontExp);
    assert.ok(Math.abs(Date.parse(frontExp) - Date.parse(nextExp)) < 2000);
  });
});
