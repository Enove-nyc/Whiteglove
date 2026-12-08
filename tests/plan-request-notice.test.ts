import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { PLAN_LABELS } from "@/lib/account-plans";

/**
 * Telling the owner that somebody asked about a paid plan.
 *
 * THIS EXISTS BECAUSE THE REQUEST ARRIVED IN COMPLETE SILENCE. It was written
 * to the store and shown on /admin/accounts, and nothing anywhere said it had
 * happened — no email, no count, not even a hint on the admin dashboard. The
 * only way to find one was to open that page and look.
 *
 * And the person who asked was told, on their own account page, "we have it,
 * and we will be in touch" — a promise the site had no mechanism to keep.
 */

const ROUTE = readFileSync("app/api/account/plan/route.ts", "utf8");
/** The CALL, not the import line at the top of the file — they read the same. */
const CALL_AT = ROUTE.indexOf("keepAlive(sendPlanRequestNotification");
const EMAIL = readFileSync("lib/email.ts", "utf8");
const ACCOUNTS = readFileSync("app/admin/accounts/page.tsx", "utf8");
const PLAN_REQUESTS = readFileSync("components/PlanRequests.tsx", "utf8");

describe("the request reaches a person", () => {
  it("sends the owner an email when somebody asks", () => {
    // THE ONE THAT MATTERS. Without this line the request is stored and
    // announced nowhere.
    assert.match(ROUTE, /sendPlanRequestNotification\(/);
  });

  it("DOES NOT AWAIT IT INTO THE RESPONSE", () => {
    // The request IS saved by this point. An email service that is slow or away
    // must not turn a saved request into an error the person sees — they would
    // ask again, and again, and the queue would fill with the same person.
    //
    // keepAlive does that on the Worker: it registers the send with
    // ctx.waitUntil and returns at once. A bare `void` looked the same but the
    // Worker cancelled it after the response, so the email never went.
    assert.ok(CALL_AT !== -1, "nothing sends the notification through keepAlive");
    assert.doesNotMatch(ROUTE, /await sendPlanRequestNotification/);
    assert.doesNotMatch(ROUTE, /void sendPlanRequestNotification/);
  });

  it("swallows a failure rather than throwing into the response", () => {
    assert.ok(CALL_AT !== -1, "nothing sends the notification");
    const helper = readFileSync("lib/keep-alive.ts", "utf8");
    assert.match(helper, /\.catch\(/, "keepAlive must swallow a rejected send");
  });

  it("sends it AFTER the request is saved, not before", () => {
    // An email about a request that then failed to save is worse than none:
    // the owner answers somebody who is not in the queue.
    const savedAt = ROUTE.indexOf("if (!saved)");
    assert.ok(savedAt !== -1 && CALL_AT > savedAt, "the email is sent before the save is checked");
  });

  it("says Advisor Pro, not pro — the label a person reads", () => {
    assert.match(ROUTE, /PLAN_LABELS\[/);
    assert.equal(PLAN_LABELS.pro, "Advisor Pro");
    assert.equal(PLAN_LABELS.starter, "Advisor Starter");
  });
});

describe("what the email says", () => {
  it("carries who asked, what for, and what they wrote", () => {
    const fn = EMAIL.slice(EMAIL.indexOf("export async function sendPlanRequestNotification"));
    for (const field of ["Who", "Asked about", "On now", "They wrote"]) {
      assert.match(fn.slice(0, 1500), new RegExp(`"${field}"`), field);
    }
  });

  it("SAYS NOTHING HAS BEEN CHARGED", () => {
    // There is no payment anywhere on this site. An email that reads like an
    // order confirmation, skimmed on a phone, would suggest money has moved.
    const fn = EMAIL.slice(EMAIL.indexOf("export async function sendPlanRequestNotification"), EMAIL.indexOf("export async function sendVerificationEmail"));
    assert.match(fn, /Nothing has been charged/);
    assert.match(fn, /no card was taken/);
  });

  it("says where to answer it", () => {
    const fn = EMAIL.slice(EMAIL.indexOf("export async function sendPlanRequestNotification"), EMAIL.indexOf("export async function sendVerificationEmail"));
    assert.match(fn, /Visitor accounts/);
  });

  it("replies to an email account and not to a phone one", () => {
    // A phone account has no inbox. A reply-to pointing at a phone number
    // bounces, which is worse than having none.
    const fn = EMAIL.slice(EMAIL.indexOf("export async function sendPlanRequestNotification"), EMAIL.indexOf("export async function sendVerificationEmail"));
    assert.match(fn, /includes\("@"\)/);
  });
});

describe("the client list cannot lose one", () => {
  it("loads plan requests with the clients", () => {
    // The email is the primary. The client list is the backstop for the day
    // an email is missed. Home no longer repeats it.
    assert.match(ACCOUNTS, /listPlanRequests\(\)/);
    assert.match(ACCOUNTS, /PlanRequests/);
  });

  it("counts only the ones still open", () => {
    assert.match(PLAN_REQUESTS, /state === "asked"/);
  });
});
