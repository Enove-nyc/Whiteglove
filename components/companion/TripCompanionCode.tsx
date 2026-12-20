"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function TripCompanionCode({ tripId, openDirectly = false, openChat = false }: { tripId: string; openDirectly?: boolean; openChat?: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  async function open() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/account/companion-code", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tripId }), cache: "no-store" });
      const data = await response.json() as { code?: string; error?: string };
      if (!response.ok || !data.code) throw new Error(data.error || "Could not open this trip.");
      if (openDirectly) {
        router.push(`/i/${encodeURIComponent(data.code)}/app${openChat ? "?screen=messages" : ""}`);
        return;
      }
      setCode(data.code);
    } catch (problem) { setError(problem instanceof Error ? problem.message : "Could not open this trip."); }
    finally { setBusy(false); }
  }
  return <div className="mt-3">
    {!code ? <button type="button" onClick={() => void open()} disabled={busy} className="min-h-11 rounded-xl bg-[#15204A] px-5 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Opening…" : openDirectly ? openChat ? "Open family chat" : "Open itinerary" : "Open the trip companion"}</button> : <>
      <p className="break-all font-mono text-sm font-semibold">{code}</p>
      <p className="mt-2 text-sm leading-6 text-stone-600">Open your own trip while signed in. Invite each traveler using their own email in the itinerary planner. Never use one person’s code for a group.</p>
      <div className="mt-2 flex flex-wrap gap-4"><a href={`/i/${encodeURIComponent(code)}/app`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">Open this trip</a><button type="button" onClick={() => { void navigator.clipboard.writeText(code).then(() => setCopied(true)).catch(() => setError("Select and copy the code shown above.")); }} className="min-h-11 text-sm underline">{copied ? "Copied" : "Copy trip code"}</button></div>
    </>}
    {error ? <p role="alert" className="mt-2 text-sm text-red-800">{error}</p> : null}
  </div>;
}
