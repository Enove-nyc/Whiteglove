import { useEffect, useRef, useState } from "react";
import { audioConnection, callError, openCall, type CallError, type CallRequest, type OpenAudio, type TripCall } from "./core";

export function useTripVoiceCall(request: CallRequest, openAudio: OpenAudio, allowMic: () => Promise<boolean>, foreground: boolean) {
  const [call, setCall] = useState<TripCall | null>(null);
  const [supported, setSupported] = useState(false);
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CallError>();
  const active = useRef<{ id: string; close: () => void } | null>(null);
  const connecting = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const action = useRef(false);
  const allowed = useRef(false);
  const unmounted = useRef(false);

  function disconnect() {
    const session = active.current;
    active.current = null;
    if (session) session.close();
    setConnected(false);
  }

  useEffect(() => {
    unmounted.current = false;
    // Invalidate an in-flight accept even if StrictMode immediately remounts.
    const lifetime = generation;
    return () => {
      unmounted.current = true;
      lifetime.current++;
      connecting.current?.abort();
      const session = active.current;
      active.current = null;
      if (session) {
        session.close();
        void request("end", session.id).catch(() => {});
      }
    };
  }, [request]);

  useEffect(() => {
    if (!foreground) return;
    let live = true;
    let accessLost = false;
    let timer: ReturnType<typeof setTimeout>;
    async function tick() {
      const epoch = generation.current;
      if (!action.current) {
        try {
          const next = openCall((await request("status")).call);
          if (!live || generation.current !== epoch || action.current) return;
          setSupported(true);
          allowed.current = true;
          if (active.current && active.current.id !== next?.id) disconnect();
          setCall(next);
        } catch (e) {
          if (!live || generation.current !== epoch || action.current) return;
          if (callError(e) === "unavailable") {
            if (allowed.current) setError("unavailable");
            allowed.current = false;
            setSupported(false);
            setCall(null);
            disconnect();
          } else if (e && typeof e === "object" && "status" in e && [401, 403, 404].includes(Number(e.status))) {
            allowed.current = false;
            accessLost = true;
            setSupported(false);
            setCall(null);
            disconnect();
          }
        } finally {
          if (live && !accessLost) timer = setTimeout(() => void tick(), 15_000);
        }
      } else if (live) timer = setTimeout(() => void tick(), 1_000);
    }
    void tick();
    return () => { live = false; clearTimeout(timer); };
  }, [foreground, request]);

  async function change(intent: "start" | "join" | "decline" | "end") {
    if (action.current || !foreground) return;
    action.current = true;
    const epoch = ++generation.current;
    const live = () => !unmounted.current && generation.current === epoch;
    setBusy(true);
    setError(undefined);
    let started: string | undefined;
    try {
      const current = openCall(call);
      if (intent === "decline" || intent === "end") {
        const id = active.current?.id ?? current?.id;
        if (intent === "end") disconnect();
        if (!id) return;
        setCall(null);
        await request(intent, id);
        return;
      }
      // Permission is a direct consequence of the user's button, not a push or poll.
      if (!await allowMic()) throw new Error("microphone");
      if (!live()) return;
      const target = intent === "start" ? openCall((await request("start")).call) : current;
      if (intent === "start") started = target?.id;
      if (!live()) {
        if (started) void request("end", started).catch(() => {});
        return;
      }
      if (!target) throw new Error("busy");
      const accepted = await request("join", target.id);
      if (!live()) { void request("end", target.id).catch(() => {}); return; }
      started = target.id;
      const endOnDisconnect = () => {
        if (!live() || active.current?.id !== target.id) return;
        disconnect();
        setCall(null);
        setError("unavailable");
        void request("end", target.id).catch(() => {});
      };
      const pending = new AbortController();
      connecting.current = pending;
      let close: () => void;
      try { close = await openAudio(audioConnection(accepted.connection), endOnDisconnect, pending.signal); }
      finally { if (connecting.current === pending) connecting.current = null; }
      if (!live()) { close(); void request("end", target.id).catch(() => {}); return; }
      active.current = { id: target.id, close };
      setConnected(true);
      setCall(openCall(accepted.call));
    } catch (e) {
      if (started) void request("end", started).catch(() => {});
      if (live()) { setError(callError(e)); setCall(null); }
    } finally {
      action.current = false;
      if (live()) setBusy(false);
    }
  }

  return { call: openCall(call), supported, connected, busy, error, change };
}
