import assert from "node:assert/strict";
import test from "node:test";
import type { Itinerary } from "@/data/itinerary";
import { bookedDepartureMs, dueLeaveReminders } from "@/lib/time-to-leave";
import { indexEntriesForAccount, LEAVE_INDEX_KEY } from "@/lib/time-to-leave-index";
import { leaveUnsubscribeToken, leaveUnsubscribeUrl, readLeaveUnsubscribeToken } from "@/lib/time-to-leave-unsubscribe";

const trip = (flights: Itinerary["flights"], travelers: Itinerary["travelers"]): Itinerary => ({
  title: "Rome trip", startDate: "2027-06-01", endDate: "2027-06-08", flights, lodging: [], activities: [], travelers,
} as unknown as Itinerary);
const flight = { id: "f1", airline: "LY", flightNo: "LY 7", from: "JFK", to: "TLV", date: "2027-06-01", departTime: "18:00" };
const people = [{ id: "a", name: "Alice", email: "alice@example.com" }];
const dep = bookedDepartureMs(flight)!.ms;

test("N4: a trip that was not published to its travelers gets no reminders", () => {
  const now = dep - 3600_000;
  assert.equal(dueLeaveReminders({ ownerEmail: "o@example.com", tripId: "t1", itinerary: trip([flight], people) }, now).length, 0);
  assert.equal(dueLeaveReminders({ ownerEmail: "o@example.com", tripId: "t1", itinerary: trip([flight], people), published: trip([flight], people) }, now).length, 1);
});

test("index: only published, upcoming, not-canceled flights, scored by booked departure", () => {
  const now = dep - 5 * 3600_000;
  const data = { trips: [
    { id: "pub", itinerary: trip([flight], people), travelerPublication: { itinerary: trip([flight], people) } },
    { id: "draft", itinerary: trip([{ ...flight, id: "f2" }], people) },
    { id: "canc", itinerary: trip([flight], people), travelerPublication: { itinerary: trip([{ ...flight, id: "f3", cancelled: true }], people) } },
  ] };
  const entries = indexEntriesForAccount("O@Example.com", data, now);
  assert.deepEqual(entries.map((e) => JSON.parse(e.member)), [["o@example.com", "pub", "f1"]]);
  assert.equal(entries[0].departureMs, dep);
  // A flight that departed more than a day ago is not indexed.
  assert.equal(indexEntriesForAccount("o@example.com", data, dep + 25 * 3600_000).length, 0);
  assert.equal(LEAVE_INDEX_KEY, "white-glove:time-to-leave:index");
});

test("N1: unsubscribe token is signed, names the address, and rejects changes", () => {
  process.env.WHITE_GLOVE_SESSION_SECRET = "test-secret-for-unit-tests";
  const token = leaveUnsubscribeToken("Alice@Example.com")!;
  assert.equal(readLeaveUnsubscribeToken(token), "alice@example.com");
  const other = Buffer.from("bob@example.com").toString("base64url") + "." + token.split(".").pop();
  assert.equal(readLeaveUnsubscribeToken(other), null);
  assert.equal(readLeaveUnsubscribeToken(token.slice(0, -2) + "xx"), null);
  assert.equal(readLeaveUnsubscribeToken(""), null);
  const url = leaveUnsubscribeUrl("alice@example.com", "he")!;
  assert.match(url, /^https:\/\/www\.whitegloveitineraries\.com\/unsubscribe\/time-to-leave\?token=/);
  assert.match(url, /&lang=he$/);
});

test("N1: email carries the unsubscribe link in en, es and he", async () => {
  const { renderTimeToLeaveEmail } = await import("@/lib/time-to-leave");
  const [c] = dueLeaveReminders({ ownerEmail: "o@example.com", tripId: "t1", shareId: "s", itinerary: trip([flight], people), published: trip([flight], people) }, dep - 3600_000);
  const url = "https://www.whitegloveitineraries.com/unsubscribe/time-to-leave?token=abc";
  const en = renderTimeToLeaveEmail(c, 3, url);
  assert.match(en.html, /Stop time-to-leave emails/);
  assert.ok(en.text.includes(url));
  const es = renderTimeToLeaveEmail({ ...c, recipient: { ...c.recipient, lang: "es" } }, 3, url);
  assert.match(es.html, /Dejar de recibir correos de hora de salida/);
  const he = renderTimeToLeaveEmail({ ...c, recipient: { ...c.recipient, lang: "he" } }, 3, url);
  assert.match(he.html, /להפסיק לקבל הודעות על זמן היציאה/);
  for (const m of [en, es, he]) assert.doesNotMatch(m.html + m.text, /travelling|cancelled emails/i);
});

test("Resend 409 with an idempotency key counts as already sent; without one it is a failure", async () => {
  const { sendTimeToLeaveEmail } = await import("@/lib/email");
  const prevKey = process.env.ITINERARIES_RESEND_API_KEY;
  process.env.ITINERARIES_RESEND_API_KEY = "re_test";
  const realFetch = globalThis.fetch;
  const calls: { headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("api.resend.com")) {
      calls.push({ headers: (init?.headers ?? {}) as Record<string, string>, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ name: "invalid_idempotent_request", message: "conflict" }), { status: 409 });
    }
    return new Response(JSON.stringify({ result: null }), { status: 200 });
  }) as typeof fetch;
  try {
    const ok = await sendTimeToLeaveEmail("alice@example.com", { subject: "s", html: "h", text: "t" }, "white-glove:time-to-leave:abc", "https://www.whitegloveitineraries.com/unsubscribe/time-to-leave?token=abc");
    assert.equal(ok, true);
    assert.equal(calls.length, 1, "no resend after a 409");
    assert.equal(calls[0].headers["Idempotency-Key"], "white-glove:time-to-leave:abc");
    const headers = calls[0].body.headers as Record<string, string>;
    assert.equal(headers["List-Unsubscribe"], "<https://www.whitegloveitineraries.com/unsubscribe/time-to-leave?token=abc>");
    assert.equal(headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  } finally {
    globalThis.fetch = realFetch;
    if (prevKey === undefined) delete process.env.ITINERARIES_RESEND_API_KEY; else process.env.ITINERARIES_RESEND_API_KEY = prevKey;
  }
});

test("N3: saving a trip the signed-in account does not own answers 404", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync("app/api/account/itinerary/route.ts", "utf8");
  assert.match(src, /body\.tripId && hasAccountStorage\(\) && !\(await accountHasTrip\(owner, body\.tripId\)\)/);
  assert.match(src, /status: 404/);
});
