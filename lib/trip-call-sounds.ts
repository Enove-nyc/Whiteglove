/**
 * Call progress sounds for the website trip call (app 2.0.9 parity), generated with Web Audio in the page: an
 * OscillatorNode and a GainNode on one AudioContext. No audio files, nothing remote.
 *
 *  - Ringback (US 440 + 480 Hz, 2 s on, 4 s off) while the caller waits and nobody has joined. Always plays.
 *  - Connect chime (660 Hz then 880 Hz) when the first other person joins. Follows the "Call sounds" setting.
 *  - End tone (880 Hz then 440 Hz) on hang up, the other side ending, a drop or no answer. Follows the setting.
 *  - Busy (US 480 + 620 Hz, 0.5 s on, 0.5 s off, about 2.5 s) when everyone declined or the call was gone. Always plays.
 *
 * Browsers block audio before a tap, so the context is created and resumed from unlock(), which the Call / Join tap
 * runs first. Sounds play through the context's default output (the same one the call audio uses), so a call starts
 * on the device's default output; only setSink() moves it, when the person picks another output.
 * Every sound can be stopped: stopAll() runs on hang up, page hide and unload, so nothing is ever left running.
 */

export const CALL_SOUNDS_KEY = "wgi-call-sounds";
export const RINGBACK = { freqs: [440, 480], onMs: 2000, offMs: 4000, gain: 0.15, maxMs: 90_000 } as const;
export const BUSY = { freqs: [480, 620], onMs: 500, offMs: 500, totalMs: 2500, gain: 0.15 } as const;
export const CONNECT_CHIME = { notes: [{ freq: 660, ms: 120 }, { freq: 880, ms: 120 }], gapMs: 40, gain: 0.18, fadeMs: 80 } as const;
export const END_TONE = { notes: [{ freq: 880, ms: 160 }, { freq: 440, ms: 200 }], gapMs: 20, gain: 0.18, fadeMs: 80 } as const;

/** The on-windows (start, end in ms) of a repeating tone that is on for onMs and off for offMs, up to totalMs. */
export function toneWindows(onMs: number, offMs: number, totalMs: number): [number, number][] {
  const out: [number, number][] = [];
  for (let at = 0; at < totalMs; at += onMs + offMs) out.push([at, Math.min(at + onMs, totalMs)]);
  return out;
}

/** The per-device "Call sounds" setting. On unless the person turned it off. A blocked storage means on. */
export function readCallSoundsOn(storage?: Pick<Storage, "getItem"> | null): boolean {
  try { return (storage ?? (typeof localStorage === "undefined" ? null : localStorage))?.getItem(CALL_SOUNDS_KEY) !== "off"; } catch { return true; }
}
export function writeCallSoundsOn(on: boolean, storage?: Pick<Storage, "setItem"> | null): void {
  try { (storage ?? (typeof localStorage === "undefined" ? null : localStorage))?.setItem(CALL_SOUNDS_KEY, on ? "on" : "off"); } catch { /* storage can be blocked */ }
}

type Param = { value: number; setValueAtTime(v: number, t: number): unknown; linearRampToValueAtTime(v: number, t: number): unknown; cancelScheduledValues(t: number): unknown };
type OscLike = { type: string; frequency: Param; connect(n: unknown): unknown; disconnect(): unknown; start(t?: number): void; stop(t?: number): void };
type GainLike = { gain: Param; connect(n: unknown): unknown; disconnect(): unknown };
export type AudioCtxLike = {
  currentTime: number; state: string; destination: unknown;
  createOscillator(): OscLike; createGain(): GainLike; resume(): Promise<void>; close?(): Promise<void>;
  setSinkId?: (id: string) => Promise<void>;
};
export type CallSoundsDeps = { create?: () => AudioCtxLike | null; storage?: (Pick<Storage, "getItem" | "setItem">) | null };

type Running = { stop: () => void };

export function createCallSounds(deps: CallSoundsDeps = {}) {
  let ctx: AudioCtxLike | null = null;
  let on = readCallSoundsOn(deps.storage ?? undefined);
  let sink = "";
  let ringback: Running | null = null;
  const oneShots = new Set<Running>();

  const make = deps.create ?? (() => {
    const C = typeof window === "undefined" ? undefined : ((window as unknown as { AudioContext?: new () => AudioCtxLike; webkitAudioContext?: new () => AudioCtxLike }).AudioContext ?? (window as unknown as { webkitAudioContext?: new () => AudioCtxLike }).webkitAudioContext);
    return C ? new C() : null;
  });

  /** Call from a tap (Call, Join): creates the context if needed and resumes it. Safe to call again. */
  function unlock(): void {
    try {
      if (!ctx) { ctx = make(); if (ctx && sink) void ctx.setSinkId?.(sink).catch(() => undefined); }
      if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    } catch { ctx = null; }
  }

  /** Plays oscillators (one per frequency) through one gain node with the given on-windows. */
  function schedule(freqs: readonly number[], windows: [number, number][], gain: number, fadeMs: number, endMs: number): Running | null {
    if (!ctx) return null;
    const c = ctx; // the one context
    const g = c.createGain();
    const t0 = c.currentTime + 0.02;
    g.gain.setValueAtTime(0, t0);
    const fade = Math.min(fadeMs, 20) / 1000;
    for (const [s, e] of windows) {
      const a = t0 + s / 1000, b = t0 + e / 1000;
      g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(gain, a + fade);
      g.gain.setValueAtTime(gain, Math.max(a + fade, b - fade)); g.gain.linearRampToValueAtTime(0, b);
    }
    g.connect(c.destination);
    const oscs = freqs.map((f) => { const o = c.createOscillator(); o.type = "sine"; o.frequency.setValueAtTime(f, t0); o.connect(g); o.start(t0); o.stop(t0 + endMs / 1000 + 0.05); return o; });
    let stopped = false;
    const run: Running = {
      stop: () => {
        if (stopped) return; stopped = true;
        try { g.gain.cancelScheduledValues(c.currentTime); g.gain.setValueAtTime(0, c.currentTime); } catch { /* closed */ }
        for (const o of oscs) { try { o.stop(); } catch { /* already stopped */ } try { o.disconnect(); } catch { /* ok */ } }
        try { g.disconnect(); } catch { /* ok */ }
        oneShots.delete(run);
      },
    };
    return run;
  }

  /** Notes one after the other: each is one oscillator in one gain node. */
  function notes(spec: { notes: readonly { freq: number; ms: number }[]; gapMs: number; gain: number; fadeMs: number }): Running | null {
    if (!ctx) return null;
    const c = ctx;
    const runs: Running[] = [];
    let at = 0;
    for (const n of spec.notes) {
      const g = c.createGain(); const o = c.createOscillator();
      const a = c.currentTime + 0.02 + at / 1000, b = a + n.ms / 1000, f = Math.min(spec.fadeMs, n.ms) / 1000;
      o.type = "sine"; o.frequency.setValueAtTime(n.freq, a);
      g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(spec.gain, a + 0.01); g.gain.setValueAtTime(spec.gain, Math.max(a + 0.01, b - f)); g.gain.linearRampToValueAtTime(0, b);
      o.connect(g); g.connect(c.destination); o.start(a); o.stop(b + 0.05);
      runs.push({ stop: () => { try { o.stop(); } catch { /* ok */ } try { o.disconnect(); g.disconnect(); } catch { /* ok */ } } });
      at += n.ms + spec.gapMs;
    }
    const run: Running = { stop: () => { runs.forEach((r) => r.stop()); oneShots.delete(run); } };
    return run;
  }

  function keep(r: Running | null) { if (r) oneShots.add(r); }

  return {
    unlock,
    enabled: () => on,
    setEnabled(next: boolean) { on = next; writeCallSoundsOn(next, deps.storage ?? undefined); },
    /** Ringback while the caller waits. Plays whatever the setting is. Stops by itself after the 90 s ring. */
    startRingback() {
      if (ringback || !ctx) return;
      ringback = schedule(RINGBACK.freqs, toneWindows(RINGBACK.onMs, RINGBACK.offMs, RINGBACK.maxMs), RINGBACK.gain, 20, RINGBACK.maxMs);
    },
    stopRingback() { ringback?.stop(); ringback = null; },
    isRingbackOn: () => ringback !== null,
    connect() { if (on) keep(notes(CONNECT_CHIME)); },
    end() { if (on) keep(notes(END_TONE)); },
    /** Busy: about 2.5 s, 0.5 s on and 0.5 s off. Plays whatever the setting is. */
    busy() { keep(schedule(BUSY.freqs, toneWindows(BUSY.onMs, BUSY.offMs, BUSY.totalMs), BUSY.gain, 20, BUSY.totalMs)); },
    /** Stops everything now (hang up, page hide, unload, unmount). */
    stopAll() { ringback?.stop(); ringback = null; for (const r of [...oneShots]) r.stop(); oneShots.clear(); },
    /** Moves the sounds to the output the person chose (the default output otherwise). */
    setSink(id: string) { sink = id; try { void ctx?.setSinkId?.(id).catch(() => undefined); } catch { /* unsupported */ } },
    /** Releases the audio context (unmount). */
    close() { this.stopAll(); const c = ctx; ctx = null; try { void c?.close?.().catch(() => undefined); } catch { /* ok */ } },
  };
}
export type CallSounds = ReturnType<typeof createCallSounds>;
