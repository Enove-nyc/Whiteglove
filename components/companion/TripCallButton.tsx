"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons/Icon";
import { CALL_COPY as COPY, fill, type CallLang as Lang } from "@/lib/trip-page-copy";
import { createCallSounds, readCallSoundsOn, type CallSounds } from "@/lib/trip-call-sounds";

type Note = "offline" | "notYet" | "busy" | "checkFailed" | "signin" | "failed" | "microphone" | "ended" | "noAnswer" | "declined";
type Call = { id: string; state: "ringing" | "active" | "ended" | "declined"; incoming: boolean; expiresAt: string };
type Connection = { url: string; token: string; expiresAt: string };
type Phase = "checking" | "ready" | "incoming" | "connecting" | "inCall" | "off";
type LiveRoom = { disconnect: () => Promise<void>; localParticipant: { setMicrophoneEnabled: (on: boolean) => Promise<unknown>; setCameraEnabled: (on: boolean) => Promise<unknown>; videoTrackPublications: Map<string, { track?: { attach: () => HTMLMediaElement } }> }; remoteParticipants: Map<string, unknown>; switchActiveDevice: (kind: MediaDeviceKind, id: string) => Promise<unknown>; startAudio: () => Promise<void> };

/** App 2.0.5 parity (NAT-021): which note a call answer gets. null = the request never reached the server (offline). */
export function callNoteFor(status: number | null): "offline" | "notYet" | "busy" | "ready" | "checkFailed" | "signin" | "failed" {
  if (status === null) return "offline";
  if (status === 503 || status === 404) return "notYet";
  if (status === 409) return "busy";
  if (status >= 200 && status < 300) return "ready";
  if (status === 401 || status === 403) return "signin";
  if (status >= 500) return "checkFailed";
  return "failed";
}

/** Two-person call, other side gone (app 2.0.10): wait this long before ending, and longer if their connection was reported lost first. */
export const PEER_LEFT_GRACE_MS = 1_500;
export const PEER_LOST_GRACE_MS = 15_000;
/** How long to wait after the other side of a two-person call is gone before ending it. */
export const peerGoneGraceMs = (connectionLost: boolean) => (connectionLost ? PEER_LOST_GRACE_MS : PEER_LEFT_GRACE_MS);

/** How often the caller checks the call while it is ringing and nobody has joined yet. */
export const RING_POLL_MS = 15_000;

/**
 * What a status check during ringing means for the caller: "noAnswer" when the server answered and there is
 * no open call any more (it ran out, or everyone declined), otherwise "keep". A failed check changes nothing.
 */
export function ringPollOutcome(status: number | null, call: { state: string; expiresAt: string } | null | undefined, now = Date.now()): "noAnswer" | "keep" {
  if (status === null || status < 200 || status >= 300) return "keep";
  if (!call || !["ringing", "active"].includes(call.state) || !(Date.parse(call.expiresAt) > now)) return "noAnswer";
  return "keep";
}

/** A microphone error from getUserMedia or LiveKit, in the app's words (core.ts callError). */
export function isMicrophoneError(e: unknown): boolean {
  const name = e && typeof e === "object" && "name" in e ? String((e as { name?: unknown }).name) : "";
  return name === "NotAllowedError" || name === "NotFoundError" || name === "SecurityError" || name === "PermissionDeniedError";
}

/** Only a LiveKit Cloud wss URL with a live token is ever opened (the app's audioConnection check). */
export function usableConnection(c?: Connection): Connection | null {
  try {
    if (!c || typeof c.url !== "string" || typeof c.token !== "string" || !c.token || !(Date.parse(c.expiresAt) > Date.now())) return null;
    const u = new URL(c.url);
    return u.protocol === "wss:" && u.hostname.endsWith(".livekit.cloud") && !u.port && !u.username && !u.password ? c : null;
  } catch { return null; }
}

/**
 * Trip voice calls in the browser, in the same LiveKit rooms as app 2.0.5 (the server names the room from the trip
 * group and the call id: lib/trip-call-store.ts roomName). POST /api/trip-group/calls status/start/join/decline/end.
 * livekit-client is loaded with a dynamic import only when a call is joined, so no page pays for it up front.
 */
export function TripCallButton({ code, lang = "en" }: { code: string; lang?: Lang }) {
  const c = COPY[lang] ?? COPY.en;
  const [phase, setPhase] = useState<Phase>("checking");
  const [note, setNote] = useState<Note | null>(null);
  const [call, setCall] = useState<Call | null>(null);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const video = useRef<HTMLDivElement | null>(null);
  const [others, setOthers] = useState(0);
  const [outputs, setOutputs] = useState<{ id: string; label: string }[]>([]);
  const [output, setOutput] = useState("");
  const room = useRef<LiveRoom | null>(null);
  const audio = useRef<HTMLDivElement>(null);
  const callId = useRef<string | null>(null);
  const peak = useRef(0);
  const lastOthers = useRef(0);
  // The other side of a two-person call dropped: "Connection lost. Reconnecting…" shows during the grace, then the call ends.
  const [peerLost, setPeerLost] = useState(false);
  const lostRef = useRef(false);
  const goneTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearGone = () => { if (goneTimer.current) { clearTimeout(goneTimer.current); goneTimer.current = null; } };
  // Call sounds (app 2.0.9): Web Audio, made on the Call / Join tap, stopped on hang up, page hide and unmount.
  const [soundsOn, setSoundsOn] = useState(true);
  const soundsRef = useRef<CallSounds | null>(null);
  const S = (): CallSounds => (soundsRef.current ??= createCallSounds());
  useEffect(() => {
    queueMicrotask(() => setSoundsOn(readCallSoundsOn()));
    const stop = () => soundsRef.current?.stopAll();
    window.addEventListener("pagehide", stop);
    window.addEventListener("beforeunload", stop);
    return () => { window.removeEventListener("pagehide", stop); window.removeEventListener("beforeunload", stop); clearGone(); soundsRef.current?.close(); soundsRef.current = null; };
  }, []);
  function toggleSounds() { const next = !soundsOn; setSoundsOn(next); S().setEnabled(next); }

  async function request(action: "status" | "start" | "join" | "decline" | "end", id?: string): Promise<{ status: number | null; body: { call?: Call | null; connection?: Connection; lastCall?: { callId: string; reason: "declined" | "missed" | "ended"; endedAt: string } } }> {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return { status: null, body: {} };
    try {
      const res = await fetch("/api/trip-group/calls", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, action, ...(id ? { callId: id } : {}) }) });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    } catch { return { status: null, body: {} }; }
  }

  function show(status: number | null) {
    const n = callNoteFor(status);
    if (n === "ready") { setNote(null); return true; }
    setNote(n); setPhase(n === "busy" || n === "failed" ? "ready" : "off"); return false;
  }

  useEffect(() => {
    let live = true;
    void (async () => {
      const r = await request("status");
      if (!live) return;
      if (!show(r.status)) return;
      const open = r.body.call && ["ringing", "active"].includes(r.body.call.state) && Date.parse(r.body.call.expiresAt) > Date.now() ? r.body.call : null;
      setCall(open); setPhase(open ? "incoming" : "ready");
    })();
    return () => { live = false; const r = room.current; room.current = null; if (r) { void r.disconnect(); if (callId.current) void request("end", callId.current); } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // While ringing (in the call, nobody else joined yet), check every 15 seconds. When the server no longer
  // has the call, stop waiting: leave the call and say "No answer".
  useEffect(() => {
    if (phase !== "inCall" || others > 0) return;
    let live = true;
    const timer = setInterval(() => {
      void (async () => {
        const id = callId.current;
        if (!id) return;
        const r = await request("status");
        if (!live || callId.current !== id || peak.current > 0) return;
        if (ringPollOutcome(r.status, r.body.call) !== "noAnswer") return;
        const lr = room.current; room.current = null; callId.current = null;
        const declined = r.body.lastCall?.reason === "declined";
        S().stopRingback(); if (declined) S().busy(); else S().end();
        setPhase("ready"); setCall(null); setOthers(0); setOutputs([]); setNote(declined ? "declined" : "noAnswer");
        if (lr) await lr.disconnect().catch(() => undefined);
        audio.current?.replaceChildren();
        video.current?.replaceChildren();
        setCameraOn(false);
        void request("end", id);
      })();
    }, RING_POLL_MS);
    return () => { live = false; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, others]);

  async function micAllowed(): Promise<boolean> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(t => t.stop());
      return true;
    } catch (e) { setNote(isMicrophoneError(e) ? "microphone" : "failed"); return false; }
  }

  async function connect(join: Connection) {
    const lk = await import("livekit-client");
    const r = new lk.Room({ adaptiveStream: false, dynacast: false });
    peak.current = 0;
    lastOthers.current = 0;
    const count = () => {
      const n = r.remoteParticipants.size;
      peak.current = Math.max(peak.current, n); setOthers(n);
      // The first other person joins: ringback stops and the connect chime plays once.
      if (n > 0) { S().stopRingback(); if (lastOthers.current === 0) S().connect(); }
      lastOthers.current = n;
    };
    r.on(lk.RoomEvent.TrackSubscribed, (track) => { if (track.kind === lk.Track.Kind.Audio) { const el = track.attach(); el.dataset.wgCallAudio = "1"; audio.current?.appendChild(el); } if (track.kind === lk.Track.Kind.Video) { const el = track.attach(); el.dataset.wgCallVideo = "1"; el.setAttribute("playsinline", "true"); video.current?.appendChild(el); } });
    r.on(lk.RoomEvent.TrackUnsubscribed, (track) => { track.detach().forEach(el => el.remove()); });
    lostRef.current = false; setPeerLost(false); clearGone();
    r.on(lk.RoomEvent.ParticipantConnected, () => { clearGone(); lostRef.current = false; setPeerLost(false); count(); });
    r.on(lk.RoomEvent.ConnectionQualityChanged, (q: unknown, p: unknown) => {
      if (p === r.localParticipant) return;
      const lost = q === lk.ConnectionQuality.Lost;
      lostRef.current = lost;
      if (peak.current === 1) setPeerLost(lost);
    });
    // A two-person call ends for the person left when the other hangs up (like WhatsApp), after a short grace (1.5 s, 15 s more if
    // their connection was reported lost first) in which "Connection lost. Reconnecting…" shows and they can come back.
    // Calls that ever had 3 or more stay open.
    r.on(lk.RoomEvent.ParticipantDisconnected, () => {
      count();
      if (r.remoteParticipants.size !== 0 || peak.current !== 1 || room.current !== (r as unknown as LiveRoom)) return;
      clearGone(); setPeerLost(true);
      goneTimer.current = setTimeout(() => {
        goneTimer.current = null;
        if (room.current === (r as unknown as LiveRoom) && r.remoteParticipants.size === 0) void hangUp("ended");
      }, peerGoneGraceMs(lostRef.current));
    });
    r.on(lk.RoomEvent.Disconnected, () => { if (room.current === (r as unknown as LiveRoom)) { room.current = null; callId.current = null; clearGone(); setPeerLost(false); S().stopRingback(); S().end(); setPhase("ready"); setCall(null); setOthers(0); } });
    await r.connect(join.url, join.token);
    room.current = r as unknown as LiveRoom;
    await r.localParticipant.setMicrophoneEnabled(true);
    setCameraOn(false);
    video.current?.replaceChildren();
    await r.startAudio().catch(() => undefined);
    count();
    // Nobody else is here yet: the caller hears ringback until someone joins (it stops on join, hang up, no answer or page hide).
    if (r.remoteParticipants.size === 0) S().startRingback();
    if (typeof HTMLMediaElement !== "undefined" && "setSinkId" in HTMLMediaElement.prototype) {
      const devices = await lk.Room.getLocalDevices("audiooutput", false).catch(() => [] as MediaDeviceInfo[]);
      setOutputs(devices.map((d, i) => ({ id: d.deviceId, label: d.label || c.output + " " + (i + 1) })));
    }
  }

  async function begin(existing?: Call) {
    // Like the app, the button is always pressable. When calls couldn't start (offline, not available yet, sign-in), pressing says why.
    S().unlock(); // inside the tap: browsers only allow audio after one
    const wasOff = phase === "off";
    setNote(null); setPhase("connecting");
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setNote("offline"); setPhase(wasOff ? "off" : "ready"); return; }
    if (wasOff) {
      const r = await request("status");
      if (!show(r.status)) return;
      const open = r.body.call && ["ringing", "active"].includes(r.body.call.state) && Date.parse(r.body.call.expiresAt) > Date.now() ? r.body.call : null;
      setCall(open); setPhase(open ? "incoming" : "ready"); return;
    }
    if (!(await micAllowed())) { setPhase(existing ? "incoming" : "ready"); return; }
    let id = existing?.id;
    if (!id) {
      const s = await request("start");
      if (!show(s.status) || !s.body.call) { if (s.status && s.status < 300) setNote("failed"); return; }
      id = s.body.call.id; setCall(s.body.call);
    }
    const j = await request("join", id);
    if (j.status === 409) S().busy(); // the call was gone when joining: busy tone
    if (!show(j.status)) return;
    const conn = usableConnection(j.body.connection);
    if (!conn) { setNote("notYet"); setPhase("off"); return; }
    callId.current = id;
    try { await connect(conn); setMuted(false); setPhase("inCall"); }
    catch (e) { setNote(isMicrophoneError(e) ? "microphone" : "failed"); setPhase("ready"); void request("end", id); callId.current = null; }
  }

  async function hangUp(reason?: "ended") {
    const r = room.current; room.current = null;
    const id = callId.current; callId.current = null;
    clearGone(); setPeerLost(false);
    S().stopRingback(); S().end(); // own hang up, the other side ending, a drop: the end tone
    setPhase("ready"); setCall(null); setOthers(0); setOutputs([]); setNote(reason ?? null);
    if (r) await r.disconnect().catch(() => undefined);
    audio.current?.replaceChildren();
    video.current?.replaceChildren();
    setCameraOn(false);
    if (id) await request("end", id);
  }

  async function decline() { if (call) await request("decline", call.id); setCall(null); setPhase("ready"); }
  async function toggleMute() { const r = room.current; if (!r) return; await r.localParticipant.setMicrophoneEnabled(muted).catch(() => undefined); setMuted(!muted); }
  async function toggleCamera() {
    const r = room.current;
    if (!r) return;
    const next = !cameraOn;
    try {
      await r.localParticipant.setCameraEnabled(next);
      setCameraOn(next);
      video.current?.querySelectorAll("[data-wg-call-local-video]").forEach((el) => el.remove());
      if (next) {
        const publication = [...r.localParticipant.videoTrackPublications.values()][0];
        const track = publication?.track;
        if (track) {
          const el = track.attach();
          el.dataset.wgCallLocalVideo = "1";
          el.setAttribute("playsinline", "true");
          el.muted = true;
          video.current?.appendChild(el);
        }
      }
    } catch {
      setCameraOn(false);
    }
  }
  async function chooseOutput(id: string) { setOutput(id); S().setSink(id); await room.current?.switchActiveDevice("audiooutput", id).catch(() => undefined); }

  // Compact speaker toggle (app 2.0.9 "Call sounds"): saved per device, aria-pressed says whether the sounds are on.
  const soundsToggle = <button type="button" aria-pressed={soundsOn} data-testid="web-call-sounds" data-on={soundsOn ? "1" : "0"} aria-label={c.sounds} title={c.sounds} onClick={toggleSounds} className={"inline-grid size-11 shrink-0 place-items-center rounded-full border " + (soundsOn ? "border-slate-300 text-[#2E211A]" : "border-slate-300 bg-slate-100 text-slate-500")}><Icon name={soundsOn ? "volume" : "volume-off"} className="size-5" /></button>;
  const pill = "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-bold disabled:opacity-60";
  return <div dir={lang === "he" ? "rtl" : "ltr"} lang={lang} data-testid="web-call" data-phase={phase} className="border-b border-slate-200 bg-white px-4 py-2">
    {phase === "inCall" ? <div data-testid="web-call-screen" className="flex flex-wrap items-center gap-3">
      <span className="inline-flex items-center gap-2 text-sm font-bold text-[#2E211A]"><span aria-hidden="true" className="size-2.5 rounded-full bg-emerald-500" />{peerLost ? c.reconnecting : others > 0 ? c.active : c.ringing}</span>
      {others > 0 && <span className="text-xs text-slate-600">{fill(c.others, { n: others + 1 })}</span>}
      <div className="ms-auto flex flex-wrap items-center gap-2">
        {soundsToggle}
        <button type="button" data-testid="web-call-camera" aria-pressed={cameraOn} onClick={() => void toggleCamera()} className={pill + (cameraOn ? " border-emerald-700 bg-emerald-50 text-emerald-900" : " border-slate-300 text-[#2E211A]")}>{cameraOn ? (lang === "es" ? "Apagar cámara" : lang === "he" ? <span lang="he" dir="rtl">כבה מצלמה</span> : "Camera off") : (lang === "es" ? "Encender cámara" : lang === "he" ? <span lang="he" dir="rtl">הפעל מצלמה</span> : "Camera on")}</button>
        <button type="button" data-testid="web-call-mute" aria-pressed={muted} onClick={() => void toggleMute()} className={pill + (muted ? " border-amber-400 bg-amber-50 text-amber-900" : " border-slate-300 text-[#2E211A]")}><Icon name="microphone" className="size-[18px]" /> {muted ? c.unmute : c.mute}</button>
        {outputs.length > 1 && <label className="text-xs"><span className="sr-only">{c.output}</span><select aria-label={c.output} value={output} onChange={e => void chooseOutput(e.target.value)} className="min-h-11 max-w-[11rem] rounded-full border border-slate-300 bg-white px-3 text-sm">{outputs.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>}
        <button type="button" data-testid="web-call-hangup" onClick={() => void hangUp()} className={pill + " border-red-700 bg-red-700 text-white"}><Icon name="phone" className="size-[18px] rotate-[135deg]" /> {c.hangUp}</button>
      </div>
    </div> : <div className="flex flex-wrap items-center gap-3">
      {phase === "incoming" && call ? <>
        <button type="button" data-testid="web-call-join" onClick={() => void begin(call)} className={pill + " border-emerald-700 bg-emerald-700 text-white"}><Icon name="phone" className="size-[18px]" /> {c.join}</button>
        <button type="button" onClick={() => void decline()} className={pill + " border-slate-300 text-[#2E211A]"}>{c.decline}</button>
      </> : <button type="button" data-testid="web-call-start" aria-label={c.start} title={c.start} onClick={() => void begin()} disabled={phase === "checking" || phase === "connecting"} className="inline-grid size-11 shrink-0 place-items-center rounded-full border border-slate-300 text-[#2E211A] disabled:opacity-60">
        <Icon name="phone" className="size-5" />
      </button>}
      {soundsToggle}
      
      <p role="status" dir="auto" className="min-w-0 flex-1 text-[0.8125rem] text-slate-600">{phase === "connecting" ? c.working : note ? c[note] : phase === "ready" ? c.ready : ""}</p>
      {<button type="button" data-testid="web-call-camera" disabled aria-disabled="true" aria-label={lang === "es" ? "Cámara, no disponible hasta que empiece una llamada" : lang === "he" ? "מצלמה, לא זמינה עד שמתחילה שיחה" : "Camera, unavailable until a call starts"} title={lang === "es" ? "Cámara, no disponible hasta que empiece una llamada" : lang === "he" ? "מצלמה, לא זמינה עד שמתחילה שיחה" : "Camera, unavailable until a call starts"} className={pill + " border-slate-300 text-slate-500"}>{lang === "es" ? "Cámara" : lang === "he" ? <span lang="he" dir="rtl">מצלמה</span> : "Camera"}</button>}
      {(note === "declined" || note === "noAnswer") && phase === "ready" ? <button type="button" data-testid="web-call-retry" onClick={() => void begin()} className={pill + " border-slate-300 text-[#2E211A]"}>{c.tryAgain}</button> : null}
    </div>}
    <div ref={audio} hidden aria-hidden="true" />
    <div ref={video} data-testid="web-call-video" className={phase === "inCall" && cameraOn ? "mt-2 grid gap-2" : "mt-2 grid gap-2"} />
  </div>;
}
