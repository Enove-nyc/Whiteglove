import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { codeOf } from "./helpers/source";
import { followAlong } from "@/lib/trip-progress";

const APP = codeOf("components/companion/CompanionApp.tsx");
const FAMILY = codeOf("components/companion/FamilyTripShell.tsx");

/**
 * The traveller's app opens on what happens next.
 *
 * The planner is dense because an advisor is deciding things. The app is the
 * opposite: somebody opens it on a pavement in a city they do not know, and
 * the only question is what happens now and how do I reach it. That answer
 * was already computed and already on the screen — as a highlighted row
 * part-way down a list, under a 196-pixel panel showing a picture of a
 * suitcase. These pin the swap.
 */

describe("what is next is the first thing on the screen", () => {
  it("the decorative panel gives way to it while a trip is running", () => {
    const next = FAMILY.indexOf("{!terms.length && upcoming &&");
    const search = FAMILY.indexOf('htmlFor="family-trip-search"');
    const day = FAMILY.indexOf('aria-label="Choose a day"');
    assert.ok(next >= 0 && next < search && next < day, "upcoming activity precedes search and the day strip");
  });

  it("it appears only while the trip is actually running", () => {
    // Not before it, not after it, and not on a day with nothing timed left.
    assert.match(FAMILY, /const upcoming = isToday \? items\[current \?\? next \?\? -1\] : undefined/);
  });

  it("it shows what is happening now in preference to what is next", () => {
    assert.match(FAMILY, /items\[current \?\? next \?\? -1\]/);
  });

  it("it opens the right stop, through the helper the day rows already use", () => {
    // Hand-rolled navigation here first, and set a field that does not exist
    // on the state — which would have opened whichever stop was last viewed.
    assert.match(FAMILY, /onClick=\{\(\) => open\(selected,current \?\? next!\)\}/);
  });
});

describe("the actions belong to the thing, and are honest about it", () => {
  it("calling, walking and the confirmation are on this screen, not one tap in", () => {
    const actions = APP.slice(APP.indexOf("function eventActions("), APP.indexOf("const nextCard ="));
    assert.match(actions, /tel:/);
    assert.match(actions, /google\.com\/maps\/dir/);
    assert.match(FAMILY, /actions\(upcoming\)/);
    assert.match(actions, /Confirmation/);
  });

  it("each one appears only when the stop actually has it", () => {
    const actions = APP.slice(APP.indexOf("function eventActions("), APP.indexOf("const nextCard ="));
    assert.match(actions, /\{item\.phone &&/);
    assert.match(actions, /\{item\.href &&/);
    // Directions to a flight or a train is not a thing — the activity screen
    // makes the same exclusion.
    assert.match(actions, /item\.kind !== "travel"/);
  });

  it("the links sit outside the button, not nested inside it", () => {
    // A link inside a button is not something a browser or a screen reader
    // can make sense of.
    const card = APP.slice(APP.indexOf("const nextCard ="), APP.indexOf("const nextActions ="));
    assert.doesNotMatch(card, /<a\s/);
  });
});

describe("the answer it shows is the one trip-progress computes", () => {
  const stops = [
    { id: "0", name: "Driver pickup", arrivalTime: "09:30" },
    { id: "1", name: "Tour", arrivalTime: "11:00" },
    { id: "2", name: "Dinner", arrivalTime: "19:00" },
  ];

  it("before the day starts, the first stop is next", () => {
    const follow = followAlong({ stops, nowMinutes: 8 * 60 });
    assert.equal(follow.next?.name, "Driver pickup");
  });

  it("mid-morning it has moved on", () => {
    const follow = followAlong({ stops, nowMinutes: 10 * 60 });
    assert.equal(follow.next?.name, "Tour");
  });

  it("after the last one there is nothing further to be next", () => {
    assert.equal(followAlong({ stops, nowMinutes: 22 * 60 }).next, null);
  });

  it("with no clock to read it falls back to the first stop, not to nothing", () => {
    // A phone that cannot say what time it is still knows what the day holds,
    // and the first stop is the honest answer to "what is next" — better than
    // an empty screen.
    const follow = followAlong({ stops, nowMinutes: null });
    assert.equal(follow.next?.name, "Driver pickup");
    assert.equal(follow.now, null);
  });

  it("once the last stop is under way, that is what it shows", () => {
    const follow = followAlong({ stops, nowMinutes: 22 * 60 });
    assert.equal(follow.now?.name, "Dinner");
  });
});
