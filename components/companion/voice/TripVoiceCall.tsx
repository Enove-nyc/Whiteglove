"use client";

import { useCallback, useEffect, useState } from "react";
import type { RemoteTrack } from "livekit-client";
import { readReply, type CallRequest, type OpenAudio } from "./core";
import { callCopy } from "./copy";
import { useTripVoiceCall } from "./hook";

const browserAudio: OpenAudio = async ({ url, token }, gone, signal) => {
  const { Room, RoomEvent, Track } = await import("livekit-client");
  signal.throwIfAborted();
  const room = new Room();
  const audio = new Map<RemoteTrack, HTMLMediaElement>();
  let closing = false;
  const detach = (track: RemoteTrack) => {
    const element = audio.get(track);
    if (!element) return;
    track.detach(element);
    element.remove();
    audio.delete(track);
  };
  const close = () => {
    if (closing) return;
    closing = true;
    signal.removeEventListener("abort", close);
    for (const track of audio.keys()) detach(track);
    void room.disconnect(true).catch(() => {});
  };
  signal.addEventListener("abort", close, { once: true });
  room.on(RoomEvent.TrackSubscribed, (track) => {
    if (track.kind !== Track.Kind.Audio || closing || audio.has(track)) return;
    const el = track.attach();
    el.autoplay = true;
    el.controls = false;
    el.hidden = true;
    audio.set(track, el);
    document.body.append(el);
  });
  room.on(RoomEvent.TrackUnsubscribed, detach);
  room.on(RoomEvent.Disconnected, () => { if (!closing) { close(); gone(); } });
  try {
    await room.connect(url, token, { autoSubscribe: true, maxRetries: 0, websocketTimeout: 10_000, peerConnectionTimeout: 12_000 });
    signal.throwIfAborted();
    await room.localParticipant.setMicrophoneEnabled(true);
    if (!room.canPlaybackAudio) await room.startAudio();
    if (closing || !room.canPlaybackAudio) throw new Error("failed");
    return close;
  } catch (error) { close(); throw error; }
};

async function browserMic() {
  return Boolean(navigator.mediaDevices?.getUserMedia);
}

export function TripVoiceCall({ code }: { code: string }) {
  const [locale, setLocale] = useState("en");
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const language = () => {
      const explicit = document.documentElement.lang;
      setLocale(explicit && !/^en(?:[-_]|$)/i.test(explicit) ? explicit : navigator.language || explicit || "en");
    };
    language();
    const observer = new MutationObserver(language);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
    const visibility = () => setVisible(!document.hidden);
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => { observer.disconnect(); document.removeEventListener("visibilitychange", visibility); };
  }, []);

  const request = useCallback<CallRequest>(async (action, callId) => {
    const response = await fetch("/api/trip-group/calls", {
      method: "POST", headers: { "Content-Type": "application/json" },
      credentials: "same-origin", cache: "no-store", signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ code, action, ...(callId ? { callId } : {}) }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error("Call request failed"), { status: response.status, code: result?.code });
    return readReply(result);
  }, [code]);
  const state = useTripVoiceCall(request, browserAudio, browserMic, visible);
  const copy = callCopy(locale);
  const rtl = /^(he|iw)([-_]|$)/i.test(locale);
  if (!state.supported && !state.error) return null;

  return <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-white px-4 py-2 text-sm text-[#15204A]" dir={rtl ? "rtl" : "ltr"}>
    {state.supported && <div className="flex flex-wrap items-center gap-2">
      {!state.connected && !state.call && <button type="button" disabled={state.busy} onClick={() => void state.change("start")} className="min-h-11 rounded-xl border border-stone-300 px-3 font-semibold disabled:opacity-60">{copy.start}</button>}
      {!state.connected && state.call && <>
        {state.call.incoming && state.call.state === "ringing" && <span role="status">{copy.incoming}</span>}
        <button type="button" disabled={state.busy} onClick={() => void state.change("join")} className="min-h-11 rounded-xl bg-[#15204A] px-3 font-semibold text-white disabled:opacity-60">{state.call.incoming && state.call.state === "ringing" ? copy.accept : copy.join}</button>
        {state.call.incoming && state.call.state === "ringing" && <button type="button" disabled={state.busy} onClick={() => void state.change("decline")} className="min-h-11 rounded-xl border border-stone-300 px-3 font-semibold disabled:opacity-60">{copy.decline}</button>}
      </>}
      {state.connected && <>
        <span role="status">{state.call?.state === "ringing" ? copy.ringing : copy.active}</span>
        <button type="button" disabled={state.busy} onClick={() => void state.change("end")} className="min-h-11 rounded-xl border border-red-300 px-3 font-semibold text-red-800 disabled:opacity-60">{copy.end}</button>
      </>}
    </div>}
    {state.busy && <span role="status">{copy.working}</span>}
    {state.error && <span role="alert">{copy[state.error]}</span>}
  </div>;
}
