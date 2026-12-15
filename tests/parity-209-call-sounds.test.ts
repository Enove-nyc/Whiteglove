/**
 * Website parity with app 2.0.9: call sounds with Web Audio (no files), a "Call sounds" setting saved on the device,
 * calls on the default output, a two-person call ends for you when the other side hangs up, and the busy / declined note.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  BUSY, CALL_SOUNDS_KEY, CONNECT_CHIME, END_TONE, RINGBACK, createCallSounds, readCallSoundsOn, toneWindows, writeCallSoundsOn, type AudioCtxLike,
} from "@/lib/trip-call-sounds";
import { CALL_COPY, type CallLang } from "@/lib/trip-page-copy";

const LANGS: CallLang[] = ["en", "es", "he"];
const src = (p: string) => readFileSync(p, "utf8");

type Osc = { freq: number; started: boolean; stopped: boolean; disconnected: boolean; gainNode: Gain | null; type: string };
type Gain = { peak: number; disconnected: boolean; sets: number[] };
function fakeContext(state = "suspended") {
  const oscs: Osc[] = []; const gains: Gain[] = []; const log = { resumed: 0, created: 0, sink: [] as string[], closed: 0 };
  const make = (): AudioCtxLike => {
    log.created++;
    const ctx: AudioCtxLike = {
      currentTime: 0, state, destination: { name: "destination" },
      createGain() {
        const g: Gain = { peak: 0, disconnected: false, sets: [] }; gains.push(g);
        const param = { value: 0, setValueAtTime(v: number) { g.sets.push(v); g.peak = Math.max(g.peak, v); }, linearRampToValueAtTime(v: number) { g.peak = Math.max(g.peak, v); }, cancelScheduledValues() {} };
        return { gain: param, connect() {}, disconnect() { g.disconnected = true; } };
      },
      createOscillator() {
        const o: Osc = { freq: 0, started: false, stopped: false, disconnected: false, gainNode: null, type: "" }; oscs.push(o);
        return {
          get type() { return o.type; }, set type(v: string) { o.type = v; },
          frequency: { value: 0, setValueAtTime(v: number) { o.freq = v; }, linearRampToValueAtTime() {}, cancelScheduledValues() {} },
          connect() {}, disconnect() { o.disconnected = true; }, start() { o.started = true; }, stop() { o.stopped = true; },
        };
      },
      async resume() { log.resumed++; ctx.state = "running"; },
      async close() { log.closed++; },
      async setSinkId(id: string) { log.sink.push(id); },
    };
    return ctx;
  };
  return { make, oscs, gains, log };
}
const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };

describe("2.0.9 call sounds: the tones", () => {
  it("match the app: ringback 440 + 480 Hz 2 s on and 4 s off, busy 480 + 620 Hz 0.5 s on and off for 2.5 s, chime up, end tone down", () => {
    assert.deepEqual([...RINGBACK.freqs], [440, 480]);
    assert.equal(RINGBACK.onMs, 2000); assert.equal(RINGBACK.offMs, 4000); assert.equal(RINGBACK.gain, 0.15); assert.equal(RINGBACK.maxMs, 90_000);
    assert.deepEqual([...BUSY.freqs], [480, 620]); assert.equal(BUSY.totalMs, 2500);
    assert.deepEqual(CONNECT_CHIME.notes.map((n) => n.freq), [660, 880]);
    assert.deepEqual(END_TONE.notes.map((n) => n.freq), [880, 440]);
    for (const spec of [CONNECT_CHIME, END_TONE]) assert.ok(spec.notes.reduce((t, n) => t + n.ms, 0) + spec.gapMs <= 450, "about 0.4 s");
  });
  it("toneWindows repeats the on and off pattern", () => {
    const w = toneWindows(2000, 4000, 90_000);
    assert.equal(w.length, 15);
    assert.deepEqual(w[0], [0, 2000]); assert.deepEqual(w[1], [6000, 8000]); assert.deepEqual(w.at(-1), [84_000, 86_000]);
    assert.deepEqual(toneWindows(500, 500, 2500), [[0, 500], [1000, 1500], [2000, 2500]]);
  });
});

describe("2.0.9 call sounds: the player", () => {
  it("makes no sound and no audio context before a tap (unlock)", () => {
    const f = fakeContext(); const s = createCallSounds({ create: f.make, storage: memory() });
    s.startRingback(); s.busy(); s.connect(); s.end();
    assert.equal(f.log.created, 0); assert.equal(f.oscs.length, 0);
  });
  it("unlock makes one context and resumes it when the browser left it suspended", () => {
    const f = fakeContext(); const s = createCallSounds({ create: f.make, storage: memory() });
    s.unlock(); s.unlock();
    assert.equal(f.log.created, 1); assert.ok(f.log.resumed >= 1);
    const running = fakeContext("running"); const s2 = createCallSounds({ create: running.make, storage: memory() }); s2.unlock();
    assert.equal(running.log.resumed, 0);
  });
  it("ringback: two oscillators at 440 and 480 Hz into a gain of 0.15; stopRingback stops and disconnects them all, and is safe twice", () => {
    const f = fakeContext(); const s = createCallSounds({ create: f.make, storage: memory() });
    s.unlock(); s.startRingback(); s.startRingback();
    assert.deepEqual(f.oscs.map((o) => o.freq), [440, 480]);
    assert.ok(f.oscs.every((o) => o.started && o.type === "sine"));
    assert.equal(f.gains.length, 1); assert.equal(f.gains[0].peak, 0.15);
    assert.equal(s.isRingbackOn(), true);
    s.stopRingback(); s.stopRingback();
    assert.ok(f.oscs.every((o) => o.stopped && o.disconnected)); assert.ok(f.gains[0].disconnected);
    assert.equal(s.isRingbackOn(), false);
  });
  it("busy: 480 and 620 Hz", () => {
    const f = fakeContext(); const s = createCallSounds({ create: f.make, storage: memory() });
    s.unlock(); s.busy();
    assert.deepEqual(f.oscs.map((o) => o.freq), [480, 620]);
  });
  it("connect chime plays 660 then 880 Hz; end tone 880 then 440 Hz", () => {
    const f = fakeContext(); const s = createCallSounds({ create: f.make, storage: memory() });
    s.unlock(); s.connect(); s.end();
    assert.deepEqual(f.oscs.map((o) => o.freq), [660, 880, 880, 440]);
  });
  it("the Call sounds setting silences the chimes (connect, end) but never ringback or busy", () => {
    const store = memory(); const f = fakeContext(); const s = createCallSounds({ create: f.make, storage: store });
    s.unlock(); s.setEnabled(false);
    assert.equal(store.m.get(CALL_SOUNDS_KEY), "off");
    s.connect(); s.end(); assert.equal(f.oscs.length, 0);
    s.startRingback(); s.busy(); assert.equal(f.oscs.length, 4);
    s.setEnabled(true); s.connect(); assert.equal(f.oscs.length, 6);
  });
  it("stopAll stops the ringback and every tone still playing", () => {
    const f = fakeContext(); const s = createCallSounds({ create: f.make, storage: memory() });
    s.unlock(); s.startRingback(); s.busy(); s.end(); s.stopAll();
    assert.ok(f.oscs.every((o) => o.stopped && o.disconnected)); assert.equal(s.isRingbackOn(), false);
  });
  it("sounds use the default output unless a person picks another one", () => {
    const f = fakeContext(); const s = createCallSounds({ create: f.make, storage: memory() });
    s.unlock(); assert.deepEqual(f.log.sink, []);
    s.setSink("speaker-1"); assert.deepEqual(f.log.sink, ["speaker-1"]);
  });
  it("close releases the audio context", () => {
    const f = fakeContext(); const s = createCallSounds({ create: f.make, storage: memory() });
    s.unlock(); s.startRingback(); s.close(); assert.equal(f.log.closed, 1); assert.equal(s.isRingbackOn(), false);
  });
  it("a browser with no Web Audio makes no sound and throws nothing", () => {
    const s = createCallSounds({ create: () => null, storage: memory() });
    s.unlock(); s.startRingback(); s.busy(); s.connect(); s.end(); s.stopAll();
  });
});

describe("2.0.9 call sounds: the setting is saved on the device", () => {
  it("is on by default, saved as off, and read back", () => {
    const m = memory();
    assert.equal(readCallSoundsOn(m), true);
    writeCallSoundsOn(false, m); assert.equal(readCallSoundsOn(m), false);
    writeCallSoundsOn(true, m); assert.equal(readCallSoundsOn(m), true);
    assert.equal(createCallSounds({ create: () => null, storage: (() => { const x = memory(); writeCallSoundsOn(false, x); return x; })() }).enabled(), false);
  });
  it("blocked storage means on and never throws", () => {
    const blocked = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
    assert.equal(readCallSoundsOn(blocked), true);
    writeCallSoundsOn(false, blocked);
  });
});

describe("2.0.9 call sounds: wiring in the call bar", () => {
  const b = src("components/companion/TripCallButton.tsx");
  it("starts audio only inside the Call / Join tap: unlock is the first thing begin() does", () => {
    assert.match(b, /async function begin\(existing\?: Call\) \{[\s\S]{0,260}S\(\)\.unlock\(\);/);
    assert.equal((b.match(/S\(\)\.unlock\(\)/g) ?? []).length, 1);
    assert.doesNotMatch(b, /useEffect\(\(\) => \{[^}]{0,80}unlock/);
  });
  it("ringback starts only while nobody else is on the call and stops on join, hang up, no answer, page hide and unmount", () => {
    assert.match(b, /if \(r\.remoteParticipants\.size === 0\) S\(\)\.startRingback\(\)/);
    assert.match(b, /if \(n > 0\) \{ S\(\)\.stopRingback\(\); if \(lastOthers\.current === 0\) S\(\)\.connect\(\); \}/);
    assert.match(b, /async function hangUp[\s\S]{0,200}S\(\)\.stopRingback\(\); S\(\)\.end\(\)/);
    assert.match(b, /S\(\)\.stopRingback\(\); if \(declined\) S\(\)\.busy\(\); else S\(\)\.end\(\)/);
    assert.match(b, /addEventListener\("pagehide", stop\)/); assert.match(b, /addEventListener\("beforeunload", stop\)/);
    assert.match(b, /soundsRef\.current\?\.close\(\)/);
  });
  it("busy tone: everyone declined while waiting, or the call was gone when joining; the declined note offers Try again", () => {
    assert.match(b, /r\.body\.lastCall\?\.reason === "declined"/);
    assert.match(b, /if \(j\.status === 409\) S\(\)\.busy\(\)/);
    assert.match(b, /setNote\(declined \? "declined" : "noAnswer"\)/);
    assert.match(b, /data-testid="web-call-retry"[\s\S]{0,120}c\.tryAgain/);
  });
  it("a two-person call ends for you when the other side hangs up, with the end tone; a call that ever had 3 stays open", () => {
    assert.match(b, /r\.remoteParticipants\.size === 0 && peak\.current === 1 && room\.current === \(r as unknown as LiveRoom\)\) void hangUp\("ended"\)/);
  });
  it("calls start on the default output: nothing picks an output until the person chooses one", () => {
    assert.equal((b.match(/setSinkId\(/g) ?? []).length, 0);
    assert.equal((b.match(/S\(\)\.setSink\(/g) ?? []).length, 1);
    assert.match(b, /async function chooseOutput\(id: string\) \{ setOutput\(id\); S\(\)\.setSink\(id\);/);
  });
  it("the Call sounds toggle is a switch with a state, a label and a tooltip, in the bar and during the call", () => {
    assert.match(b, /role="switch" aria-checked=\{soundsOn\} data-testid="web-call-sounds"[^\n]{0,200}title=\{c\.sounds\}/);
    assert.equal((b.match(/\{soundsToggle\}/g) ?? []).length, 2);
    assert.match(b, /start-\[18px\]/, "the knob moves with the direction of the page (start, not left)");
  });
  it("the strings exist in en, es and he, and the Hebrew is Hebrew", () => {
    for (const k of ["sounds", "declined", "tryAgain"] as const) {
      assert.equal(new Set(LANGS.map((l) => CALL_COPY[l][k])).size, 3, k);
      assert.match(CALL_COPY.he[k], /[\u0590-\u05FF]/);
      assert.doesNotMatch(CALL_COPY.en[k], /[\u0590-\u05FF]/);
    }
    assert.equal(CALL_COPY.en.sounds, "Call sounds");
  });
  it("uses no audio files and nothing remote", () => {
    const sounds = src("lib/trip-call-sounds.ts");
    assert.doesNotMatch(sounds, /new Audio\(|\.mp3|\.wav|\.ogg|fetch\(|https?:\/\//);
  });
});
