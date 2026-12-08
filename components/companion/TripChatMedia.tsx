"use client";

/**
 * Photos and voice notes in the trip-group chat (web parity with app 2.0.3).
 *
 * The same moves as the companion chat (CompanionApp): pick a photo or take
 * one with the camera, which is shrunk to a JPEG on the phone before it is
 * sent; or tap the mic, talk, tap again to stop, then send. Nothing fails
 * silently: every refusal (a picture too large, a mic that is off, a server
 * that says no) shows a sentence a person can act on.
 */
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { chatMediaUrl } from "@/lib/chat-media";
import type { TripGroupMessage } from "@/lib/trip-group-store";

const IMAGE_LIMIT = 2 * 1024 * 1024;
const AUDIO_LIMIT = 2 * 1024 * 1024;
const MAX_RECORDING_MS = 120_000;

export type TripChatSendReply = {
  messages?: TripGroupMessage[];
  member?: { id: string; name: string };
  names?: Record<string, string>;
  needsName?: boolean;
  error?: string;
  code?: string;
};

function formatDuration(ms: number | undefined): string {
  if (!ms || !Number.isFinite(ms)) return "";
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** A message's body: its text, or its photo or voice note (members only, via ?share=). */
export function TripChatMessageBody({ message, code, mine }: { message: TripGroupMessage; code: string; mine: boolean }) {
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const caption = message.text ? <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{message.text}</p> : null;
  if (!message.kind || !message.mediaId) return <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">{message.text}</p>;
  const url = `${chatMediaUrl(message.mediaId, code)}${attempt ? `&r=${attempt}` : ""}`;
  const retry = <button type="button" onClick={() => { setFailed(false); setAttempt((n) => n + 1); }} className={`mt-1 min-h-11 text-left text-sm underline ${mine ? "text-white" : "text-red-800"}`}>Couldn’t load this. Tap to try again.</button>;
  if (message.kind === "image") {
    return <div className="mt-1">
      {failed ? retry : <a href={url} target="_blank" rel="noreferrer" aria-label="Open photo full size">
        {/* eslint-disable-next-line @next/next/no-img-element -- private, per-viewer file; next/image would cache it */}
        <img key={attempt} src={url} alt={message.text || "Photo"} loading="lazy" onError={() => setFailed(true)} className="max-h-72 w-auto max-w-full rounded-xl object-cover" />
      </a>}
      {caption}
    </div>;
  }
  return <div className="mt-1">
    {failed ? retry : <div className="flex flex-wrap items-center gap-2">
      <audio key={attempt} controls preload="metadata" src={url} onError={() => setFailed(true)} className="h-10 max-w-full" aria-label={`Voice note ${formatDuration(message.durationMs)}`} />
      {message.durationMs ? <span className="text-xs opacity-80">{formatDuration(message.durationMs)}</span> : null}
    </div>}
    {caption}
  </div>;
}

const noSubscribe = () => () => {};
const recorderSupported = () => typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

type Staged = { kind: "image" | "audio"; blob: Blob; previewUrl: string; durationMs?: number; clientMessageId: string };

function newClientId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Downscale, then step JPEG quality down until it fits — as CompanionApp's compressImage. */
async function compressImage(file: Blob, maxBytes: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const MAX_DIM = 1600;
  let { width, height } = bitmap;
  if (width > MAX_DIM || height > MAX_DIM) {
    const scale = MAX_DIM / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) { bitmap.close(); return file; }
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  for (let quality = 0.85; quality >= 0.4; quality -= 0.15) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) break;
    if (blob.size <= maxBytes || quality <= 0.4) return blob;
  }
  return file;
}

function sendFailure(status: number, data: TripChatSendReply): string {
  if (data.error) return data.error;
  if (status === 413) return "That's too big to send. Try a shorter voice note or another photo.";
  if (status === 429) return "That's a lot at once. Wait a little and try again.";
  if (status === 401 || status === 403) return "Your sign-in has ended. Sign in again to send photos and voice notes.";
  return "Something went wrong on our side. Nothing was sent; try again in a moment.";
}

/**
 * Attach (photo from a file or the camera) and a tap-to-record voice note.
 * `onSent` gets the same reply as a text send, so the chat updates the same way.
 */
export function TripChatMediaComposer({ code, channel, disabled, onSent }: {
  code: string; channel: string; disabled?: boolean; onSent: (data: TripChatSendReply) => void;
}) {
  const id = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const stopTimer = useRef(0);
  const [staged, setStaged] = useState<Staged | null>(null);
  const [recording, setRecording] = useState(false);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState("");
  const canRecord = useSyncExternalStore(noSubscribe, recorderSupported, () => false);

  useEffect(() => () => {
    window.clearTimeout(stopTimer.current);
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
  }, []);
  useEffect(() => () => { if (staged) URL.revokeObjectURL(staged.previewUrl); }, [staged]);

  async function pickImage(file: File | null | undefined) {
    if (!file || sending) return;
    setNote("");
    if (!/^image\//.test(file.type)) { setNote("That is not a picture. Choose a JPG, PNG or WEBP photo."); return; }
    const accepted = /^image\/(jpeg|png|webp)$/i;
    let blob: Blob = file;
    if (file.size > IMAGE_LIMIT * 0.95 || !accepted.test(file.type)) {
      try { blob = await compressImage(file, Math.floor(IMAGE_LIMIT * 0.95)); } catch { /* checked below */ }
    }
    if (!accepted.test(blob.type)) { setNote("That image format isn't supported here. Try a JPG or PNG."); return; }
    if (blob.size > IMAGE_LIMIT) { setNote("That picture is too large (2 MB at most)."); return; }
    setStaged({ kind: "image", blob, previewUrl: URL.createObjectURL(blob), clientMessageId: newClientId() });
  }

  async function startRecording() {
    if (sending || recording) return;
    if (!canRecord) { setNote("This browser can't record a voice note."); return; }
    setNote("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const durationMs = Math.min(MAX_RECORDING_MS, Date.now() - startedAt.current);
        const type = (recorder.mimeType || "audio/webm").split(";")[0];
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];
        if (blob.size === 0) { setNote("Nothing was recorded. Try again and speak after tapping Record."); return; }
        if (blob.size > AUDIO_LIMIT) { setNote("That voice note is too long to send (2 MB at most). Try a shorter one."); return; }
        setStaged({ kind: "audio", blob, previewUrl: URL.createObjectURL(blob), durationMs, clientMessageId: newClientId() });
      };
      recorderRef.current = recorder;
      startedAt.current = Date.now();
      recorder.start();
      setRecording(true);
      // Two minutes is the cap the app uses too; stop by itself there.
      stopTimer.current = window.setTimeout(() => stopRecording(), MAX_RECORDING_MS);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") setNote("Microphone access is off. Allow the microphone for this site in your browser settings, then try again.");
      else if (name === "NotReadableError" || name === "AbortError") setNote("The microphone is busy in another app. Close anything using it and try again.");
      else if (name === "NotFoundError") setNote("No microphone was found on this device.");
      else setNote("Couldn't reach the microphone. Check this site's microphone permission.");
    }
  }

  function stopRecording() {
    window.clearTimeout(stopTimer.current);
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    recorderRef.current = null;
    setRecording(false);
  }

  async function sendStaged() {
    if (!staged || sending) return;
    setSending(true); setNote("");
    try {
      // The raw bytes, never base64: POST /api/trip-group/media streams them to storage.
      const response = await fetch("/api/trip-group/media", {
        method: "POST", cache: "no-store", body: staged.blob,
        headers: {
          "Content-Type": staged.blob.type || (staged.kind === "image" ? "image/jpeg" : "audio/webm"),
          "X-WGI-Trip": code, "X-WGI-Channel": channel, "X-WGI-Client-Message-Id": staged.clientMessageId,
          ...(staged.durationMs ? { "X-WGI-Duration-Ms": String(staged.durationMs) } : {}),
        },
      });
      const data = (await response.json().catch(() => ({}))) as TripChatSendReply;
      if (!response.ok) { setNote(`Not sent. ${sendFailure(response.status, data)}`); return; }
      setStaged(null);
      onSent(data);
    } catch {
      setNote("No connection. Nothing was sent; try again when you're back online.");
    } finally {
      setSending(false);
    }
  }

  const busy = disabled || sending;
  return <div className="shrink-0">
    {note ? <p role="alert" className="mb-2 rounded-xl bg-white p-3 text-sm text-red-800">{note}</p> : null}
    {staged ? <div className="mb-2 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2" aria-label={staged.kind === "image" ? "Photo ready to send" : "Voice note ready to send"}>
      {staged.kind === "image"
        // eslint-disable-next-line @next/next/no-img-element -- a local object URL preview
        ? <img src={staged.previewUrl} alt="Photo to send" className="h-16 w-16 rounded-lg object-cover" />
        : <audio controls src={staged.previewUrl} className="h-10 max-w-[220px]" aria-label="Voice note to send" />}
      <span className="text-sm text-stone-600">{staged.kind === "image" ? "Photo" : `Voice note ${formatDuration(staged.durationMs)}`}</span>
      <div className="ml-auto flex gap-2">
        <button type="button" onClick={() => { setStaged(null); setNote(""); }} disabled={sending} className="min-h-11 rounded-xl px-3 text-sm underline">Remove</button>
        <button type="button" onClick={() => void sendStaged()} disabled={busy} className="min-h-11 rounded-xl bg-[#15204A] px-4 text-sm font-semibold text-white disabled:opacity-50">{sending ? "Sending…" : note ? "Try again" : "Send"}</button>
      </div>
    </div> : null}
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <input ref={fileRef} id={`${id}-photo`} type="file" accept="image/jpeg,image/png,image/webp,image/*" className="sr-only" tabIndex={-1}
        onChange={(e) => { void pickImage(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={cameraRef} id={`${id}-camera`} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1}
        onChange={(e) => { void pickImage(e.target.files?.[0]); e.target.value = ""; }} />
      <button type="button" disabled={busy || recording} onClick={() => fileRef.current?.click()} className="min-h-11 rounded-full border border-stone-300 bg-white px-4 text-sm font-semibold text-[#15204A] disabled:opacity-50">Attach photo</button>
      <button type="button" disabled={busy || recording} onClick={() => cameraRef.current?.click()} className="min-h-11 rounded-full border border-stone-300 bg-white px-4 text-sm font-semibold text-[#15204A] disabled:opacity-50">Take photo</button>
      {recording
        ? <button type="button" onClick={stopRecording} aria-pressed="true" className="min-h-11 rounded-full bg-red-700 px-4 text-sm font-semibold text-white">● Stop recording</button>
        : <button type="button" disabled={busy || !canRecord} onClick={() => void startRecording()} title={canRecord ? "Tap to record, tap again to stop" : "This browser can't record a voice note"} className="min-h-11 rounded-full border border-stone-300 bg-white px-4 text-sm font-semibold text-[#15204A] disabled:opacity-50">🎙 Voice note</button>}
      {recording ? <span role="status" className="text-sm text-red-800">Recording… tap Stop when you’re done (2 minutes at most).</span> : null}
    </div>
  </div>;
}
