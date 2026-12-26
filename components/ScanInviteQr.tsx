"use client";

import { useEffect, useRef, useState } from "react";

type Detector = { detect(source: CanvasImageSource): Promise<Array<{ rawValue?: string }>> };

function allowedInvite(raw: string) {
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    if (!/^\/(join|i|t)\b/.test(url.pathname) && !url.pathname.startsWith("/join") && !url.pathname.startsWith("/i/") && !url.pathname.startsWith("/t/")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Scan a trip invite QR with the camera when the browser can read QR codes. */
export default function ScanInviteQr() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState(false);
  const [pasted, setPasted] = useState("");

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const DetectorCtor = (window as unknown as { BarcodeDetector?: new (opts: { formats: string[] }) => Detector }).BarcodeDetector;
    void (async () => {
      if (!DetectorCtor || !navigator.mediaDevices?.getUserMedia) {
        setStatus("This browser cannot scan a QR code. Paste the invite link instead.");
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        const detector = new DetectorCtor({ formats: ["qr_code"] });
        const tick = async () => {
          if (stopped || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const found = codes.map((c) => c.rawValue || "").find(Boolean);
            const next = found ? allowedInvite(found) : null;
            if (next) {
              stopped = true;
              window.location.assign(next);
              return;
            }
          } catch { /* keep scanning */ }
          timer = window.setTimeout(() => void tick(), 400);
        };
        void tick();
      } catch {
        setStatus("Camera access was not allowed. Paste the invite link instead.");
      }
    })();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [open]);

  function openPasted() {
    const next = allowedInvite(pasted.trim());
    if (!next) {
      setStatus("That is not a White Glove invite link.");
      return;
    }
    window.location.assign(next);
  }

  return (
    <div className="mt-5 border-t border-[var(--gold-light)] pt-4">
      <button type="button" className="min-h-11 font-semibold text-[var(--navy)] underline" onClick={() => setOpen((v) => !v)}>
        {open ? "Hide QR scanner" : "Scan an invite QR"}
      </button>
      {open && (
        <div className="mt-3">
          <video ref={videoRef} className="w-full max-w-xs rounded-md bg-black" muted playsInline />
          <label className="mt-3 block text-sm text-stone-600">
            Or paste the invite link
            <input value={pasted} onChange={(e) => setPasted(e.target.value)} className="mt-1 w-full rounded-md border border-[var(--gold-light)] px-3 py-2 text-sm" />
          </label>
          <button type="button" onClick={openPasted} className="mt-2 min-h-11 font-semibold text-[var(--navy)] underline">Open invite</button>
          {status && <p role="status" className="mt-2 text-sm text-stone-600">{status}</p>}
        </div>
      )}
    </div>
  );
}
