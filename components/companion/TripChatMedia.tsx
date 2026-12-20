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
import { fill } from "@/lib/trip-page-copy";
import { chatMediaUrl } from "@/lib/chat-media";
import type { TripGroupMessage } from "@/lib/trip-group-store";
import { Icon } from "@/components/icons/Icon";
import { CHAT_COPY } from "@/lib/trip-page-copy";
import { useTripLang } from "@/components/companion/trip-lang";
import { CALL_ENTRIES_HEADER } from "@/lib/trip-chat-call-entries-client";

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
  const t = CHAT_COPY[useTripLang()];
  const caption = message.text ? <p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 [unicode-bidi:plaintext]">{message.text}</p> : null;
  if (!message.kind || !message.mediaId) return <p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 [unicode-bidi:plaintext]">{message.text}</p>;
  const url = `${chatMediaUrl(message.mediaId, code)}${attempt ? `&r=${attempt}` : ""}`;
  const retry = <button type="button" onClick={() => { setFailed(false); setAttempt((n) => n + 1); }} className={`mt-1 min-h-11 text-start text-sm underline ${mine ? "text-white" : "text-red-800"}`}>{t.loadFail}</button>;
  if (message.kind === "image") {
    return <div className="mt-1">
      {failed ? retry : <a href={url} target="_blank" rel="noreferrer" aria-label={t.openPhoto}>
        {/* eslint-disable-next-line @next/next/no-img-element -- private, per-viewer file; next/image would cache it */}
        <img key={attempt} src={url} alt={message.text || t.photo} loading="lazy" onError={() => setFailed(true)} className="max-h-72 w-auto max-w-full rounded-xl object-cover" />
      </a>}
      {caption}
    </div>;
  }
  return <div className="mt-1">
    {failed ? retry : <div className="flex flex-wrap items-center gap-2">
      <audio key={attempt} controls preload="metadata" src={url} onError={() => setFailed(true)} className="h-10 max-w-full" aria-label={`${t.voiceNoteLabel} ${formatDuration(message.durationMs)}`} />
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

function sendFailure(status: number, data: TripChatSendReply, t: (typeof CHAT_COPY)["en"]): string {
  if (data.error) return data.error;
  if (status === 413) return t.e413;
  if (status === 429) return t.e429;
  if (status === 401 || status === 403) return t.e401;
  return t.e500;
}

/**
 * Attach (photo from a file or the camera) and a tap-to-record voice note.
 * `onSent` gets the same reply as a text send, so the chat updates the same way.
 */
export function TripChatMediaComposer({ code, channel, disabled, onSent, draft, onDraftChange, onSendText, textBusy }: {
  code: string; channel: string; disabled?: boolean; onSent: (data: TripChatSendReply) => void;
  draft: string; onDraftChange: (value: string) => void; onSendText: () => void; textBusy?: boolean;
}) {
  const id = useId();
  const t = CHAT_COPY[useTripLang()];
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const cameraButtonRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const stopTimer = useRef(0);
  const [staged, setStaged] = useState<Staged | null>(null);
  const [recording, setRecording] = useState(false);
  // What happens when the recorder stops: "review" (the stop button: listen first), "send" (the send arrow) or "discard" (the trash).
  const afterStop = useRef<"review" | "send" | "discard">("review");
  const [elapsed, setElapsed] = useState(0);
  const sendRef = useRef<(item?: Staged) => Promise<void>>(async () => {});
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState("");
  const canRecord = useSyncExternalStore(noSubscribe, recorderSupported, () => false);

  // The live timer on the recording bar.
  useEffect(() => {
    if (!recording) return;
    const tick = window.setInterval(() => setElapsed(Math.min(MAX_RECORDING_MS, Date.now() - startedAt.current)), 500);
    return () => window.clearInterval(tick);
  }, [recording]);
  useEffect(() => () => {
    window.clearTimeout(stopTimer.current);
    afterStop.current = "discard";
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
  }, []);
  useEffect(() => () => { if (staged) URL.revokeObjectURL(staged.previewUrl); }, [staged]);
  // The take/choose menu closes on Escape (focus back on the camera button) and on a tap anywhere else.
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setMenu(false); cameraButtonRef.current?.focus(); } };
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && (menuRef.current?.contains(target) || cameraButtonRef.current?.contains(target))) return;
      setMenu(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, [menu]);

  async function pickImage(file: File | null | undefined) {
    if (!file || sending) return;
    setNote("");
    if (!/^image\//.test(file.type)) { setNote(t.notPicture); return; }
    const accepted = /^image\/(jpeg|png|webp)$/i;
    let blob: Blob = file;
    if (file.size > IMAGE_LIMIT * 0.95 || !accepted.test(file.type)) {
      try { blob = await compressImage(file, Math.floor(IMAGE_LIMIT * 0.95)); } catch { /* checked below */ }
    }
    if (!accepted.test(blob.type)) { setNote(t.badFormat); return; }
    if (blob.size > IMAGE_LIMIT) { setNote(t.tooLarge); return; }
    setStaged({ kind: "image", blob, previewUrl: URL.createObjectURL(blob), clientMessageId: newClientId() });
  }

  async function startRecording() {
    if (sending || recording) return;
    setMenu(false);
    if (!canRecord) { setNote(t.noRecord); return; }
    setNote("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ["audio/webm", "audio/mp4", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const how = afterStop.current;
        afterStop.current = "review";
        if (how === "discard") { chunksRef.current = []; return; }
        const durationMs = Math.min(MAX_RECORDING_MS, Date.now() - startedAt.current);
        const type = (recorder.mimeType || "audio/webm").split(";")[0];
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];
        if (blob.size === 0) { setNote(t.silent); return; }
        if (blob.size > AUDIO_LIMIT) { setNote(t.voiceTooLong); return; }
        const clip: Staged = { kind: "audio", blob, previewUrl: "", durationMs, clientMessageId: newClientId() };
        // The send arrow sends straight away, like the app; the stop button keeps the review step.
        if (how === "send") void sendRef.current(clip);
        else setStaged({ ...clip, previewUrl: URL.createObjectURL(blob) });
      };
      recorderRef.current = recorder;
      startedAt.current = Date.now();
      afterStop.current = "review";
      setElapsed(0);
      recorder.start();
      setRecording(true);
      // Two minutes is the cap the app uses too; stop by itself there.
      stopTimer.current = window.setTimeout(() => stopRecording(), MAX_RECORDING_MS);
    } catch (err) {
      const name = err instanceof DOMException ? err.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") setNote(t.micOff);
      else if (name === "NotReadableError" || name === "AbortError") setNote(t.micBusy);
      else if (name === "NotFoundError") setNote(t.micNone);
      else setNote(t.micFail);
    }
  }

  function stopRecording() {
    window.clearTimeout(stopTimer.current);
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    recorderRef.current = null;
    setRecording(false);
  }

  /** Stop the recorder and then review it (stop), send it at once (send arrow) or throw it away (trash). */
  function finishRecording(how: "review" | "send" | "discard") { afterStop.current = how; stopRecording(); }

  async function sendStaged(item: Staged | null = staged) {
    if (!item || sending) return;
    const target = item;
    setSending(true); setNote("");
    try {
      // The raw bytes, never base64: POST /api/trip-group/media streams them to storage.
      const response = await fetch("/api/trip-group/media", {
        method: "POST", cache: "no-store", body: target.blob,
        headers: {
          "Content-Type": target.blob.type || (target.kind === "image" ? "image/jpeg" : "audio/webm"),
          "X-WGI-Trip": code, "X-WGI-Channel": channel, ...CALL_ENTRIES_HEADER, "X-WGI-Client-Message-Id": target.clientMessageId,
          ...(target.durationMs ? { "X-WGI-Duration-Ms": String(target.durationMs) } : {}),
        },
      });
      const data = (await response.json().catch(() => ({}))) as TripChatSendReply;
      if (!response.ok) { keepForRetry(target); setNote(`${t.notSent} ${sendFailure(response.status, data, t)}`); return; }
      setStaged(null);
      onSent(data);
    } catch {
      keepForRetry(target);
      setNote(t.noConnection);
    } finally {
      setSending(false);
    }
  }
  /** A recording sent straight from the bar is not staged yet; when the send fails it is, so the retry arrow can try again. */
  function keepForRetry(item: Staged) { if (!item.previewUrl) setStaged({ ...item, previewUrl: URL.createObjectURL(item.blob) }); }
  useEffect(() => { sendRef.current = sendStaged; });

  const busy = disabled || sending;
  const hasText = draft.trim().length > 0;
  const round = "grid size-11 shrink-0 place-items-center rounded-full disabled:opacity-50";
  return <div className="shrink-0">
    {note ? <p role="alert" className="mb-2 rounded-xl bg-white p-3 text-sm text-red-800">{note}</p> : null}
    {staged ? <div className="mb-2 flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2" aria-label={staged.kind === "image" ? t.photoReady : t.voiceReady}>
      {staged.kind === "image"
        // eslint-disable-next-line @next/next/no-img-element -- a local object URL preview
        ? <img src={staged.previewUrl} alt={t.photoToSend} className="h-16 w-16 rounded-lg object-cover" />
        : <audio controls src={staged.previewUrl} className="h-10 max-w-[220px]" aria-label={t.voiceNoteToSend} />}
      <span className="text-sm text-stone-600">{staged.kind === "image" ? t.photo : t.voiceNote + " " + formatDuration(staged.durationMs)}</span>
      {/* Icons, not words (app 2.0.6, NAT-049): a trash can to throw it away and a send arrow, each with its spoken label. */}
      <div className="ms-auto flex gap-2">
        <button type="button" data-testid="chat-staged-remove" onClick={() => { setStaged(null); setNote(""); }} disabled={sending} aria-label={staged.kind === "image" ? t.removePhoto : t.discardVoice} title={staged.kind === "image" ? t.removePhoto : t.discardVoice} className="grid size-11 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-[#15204A] disabled:opacity-50"><Icon name="trash" className="size-5" strokeWidth={2} /></button>
        <button type="button" data-testid="chat-staged-send" onClick={() => void sendStaged()} disabled={busy} aria-label={sending ? t.sending : note ? t.retry : staged.kind === "image" ? t.sendPhoto : t.sendVoice} title={staged.kind === "image" ? t.sendPhoto : t.sendVoice} className={"grid size-11 shrink-0 place-items-center rounded-full bg-[#15204A] text-white disabled:opacity-50" + (sending ? " animate-pulse" : "")}><Icon name="send" className="size-5 rtl:-scale-x-100" strokeWidth={2} /></button>
      </div>
    </div> : null}
    <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/*" className="sr-only" tabIndex={-1} onChange={(e) => { void pickImage(e.target.files?.[0]); e.target.value = ""; setMenu(false); }} />
    <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} onChange={(e) => { void pickImage(e.target.files?.[0]); e.target.value = ""; setMenu(false); }} />
    <form onSubmit={(event) => { event.preventDefault(); if (hasText && !busy) onSendText(); }} className="relative flex shrink-0 items-end gap-2 rounded-2xl border border-slate-200 bg-white p-2">
      {recording ? <div data-testid="chat-recording" className="flex min-h-11 w-full items-center gap-2">
        {/* The recording bar (app 2.0.6, NAT-049): a red dot and the time on one side, a trash can (throw it away), a stop square (listen first) and a send arrow (send now) on the other. */}
        <span aria-hidden="true" className="ms-2 size-3 shrink-0 animate-pulse rounded-full bg-red-700" />
        <span role="status" className="sr-only">{t.recording}</span>
        <span aria-hidden="true" data-testid="chat-recording-time" className="min-w-0 flex-1 text-sm font-semibold text-red-800"><bdi dir="ltr" className="tabular-nums">{fill(t.recordingStatus, { time: formatDuration(elapsed) || "0:00", max: formatDuration(MAX_RECORDING_MS) })}</bdi></span>
        <button type="button" data-testid="chat-voice-discard" onClick={() => finishRecording("discard")} aria-label={t.discardVoice} title={t.discardVoice} className={round + " border border-slate-200 bg-white text-[#15204A]"}><Icon name="trash" className="size-5" strokeWidth={2} /></button>
        <button type="button" data-testid="chat-stop" onClick={() => finishRecording("review")} aria-label={t.stopRecording} title={t.stopRecording} className={round + " bg-red-700 text-white"}><Icon name="stop" className="size-5" /></button>
        <button type="button" data-testid="chat-voice-send" onClick={() => finishRecording("send")} aria-label={t.sendVoice} title={t.sendVoice} className={round + " bg-[#C6A15B] text-[#292524]"}><Icon name="send" className="size-5 rtl:-scale-x-100" strokeWidth={2} /></button>
      </div> : <>
      {menu && <div ref={menuRef} role="menu" aria-label={t.camera} className="absolute bottom-full start-2 z-10 mb-2 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
        <button type="button" role="menuitem" onClick={() => cameraRef.current?.click()} className="flex min-h-11 w-full items-center px-4 text-start text-sm font-semibold">{t.takePhoto}</button>
        <button type="button" role="menuitem" onClick={() => fileRef.current?.click()} className="flex min-h-11 w-full items-center border-t border-slate-100 px-4 text-start text-sm font-semibold">{t.choosePhoto}</button>
      </div>}
      <button ref={cameraButtonRef} type="button" data-testid="chat-camera" disabled={busy || recording} onClick={() => setMenu(v => !v)} aria-label={t.camera} title={t.camera} aria-haspopup="menu" aria-expanded={menu} className={round + " text-[#15204A] hover:bg-slate-100"}><Icon name="camera" className="size-[22px]" /></button>
      <label htmlFor={id + "-message"} className="sr-only">{t.messageLabel}</label>
      <textarea id={id + "-message"} dir="auto" value={draft} onChange={(event) => onDraftChange(event.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (hasText && !busy) onSendText(); } }} maxLength={2000} rows={1} disabled={textBusy} placeholder={t.placeholder} className="min-h-11 min-w-0 flex-1 resize-none rounded-xl border border-slate-200 p-2.5 text-base [unicode-bidi:plaintext]" />
      {hasText
          ? <button type="submit" data-testid="chat-send" disabled={busy} aria-label={textBusy ? t.sending : t.send} title={t.send} className={round + " bg-[#C6A15B] text-[#292524]"}><Icon name="send" className="size-5 rtl:-scale-x-100" /></button>
          : <button type="button" data-testid="chat-mic" disabled={busy || !canRecord} onClick={() => void startRecording()} aria-label={t.mic} title={canRecord ? t.mic : t.noRecord} className={round + " bg-[#C6A15B] text-[#292524]"}><Icon name="microphone" className="size-5" /></button>}
      </>}
    </form>
  </div>;
}
