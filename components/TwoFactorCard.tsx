"use client";

import { useEffect, useState } from "react";

/** Turn authenticator two-step sign-in on or off for the signed-in account. */
export default function TwoFactorCard() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [secret, setSecret] = useState("");
  const [uri, setUri] = useState("");
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    void fetch("/api/native/v1/auth/2fa", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) { setEnabled(null); return; }
      const body = await response.json() as { enabled?: boolean };
      setEnabled(body.enabled === true);
    }).catch(() => setEnabled(null));
  }, []);

  async function post(action: "begin" | "verify" | "disable") {
    setNote("");
    const response = await fetch("/api/native/v1/auth/2fa", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(action === "begin" ? { action } : { action, code }),
    });
    const body = await response.json().catch(() => ({})) as { secret?: string; otpauthUri?: string; error?: string };
    if (!response.ok) { setNote(body.error || "Could not update two-step sign-in."); return; }
    if (action === "begin") {
      setSecret(body.secret ?? "");
      setUri(body.otpauthUri ?? "");
      return;
    }
    setEnabled(action === "verify");
    setSecret("");
    setUri("");
    setCode("");
  }

  if (enabled === null) return null;
  return (
    <section aria-labelledby="two-step-heading" className="mt-10">
      <h2 id="two-step-heading" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Two-step sign-in</h2>
      <p className="mt-3 text-sm text-stone-600">{enabled ? "On" : "Off"}</p>
      {!enabled && !secret && (
        <button type="button" onClick={() => void post("begin")} className="mt-4 min-h-11 rounded-xl bg-[#15204A] px-4 text-sm font-semibold text-white">Turn on</button>
      )}
      {secret && (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-stone-600">Add this key in your authenticator app, then enter the 6-digit code.</p>
          <p className="break-all font-mono text-sm text-[var(--navy)]">{secret}</p>
          {uri && <a href={uri} className="inline-flex min-h-11 items-center text-sm font-semibold underline">Open authenticator</a>}
          <label className="block text-sm font-semibold text-[var(--navy)]">Authenticator code
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3" />
          </label>
          <button type="button" onClick={() => void post("verify")} className="min-h-11 rounded-xl bg-[#15204A] px-4 text-sm font-semibold text-white">Confirm</button>
        </div>
      )}
      {enabled && (
        <div className="mt-4 space-y-3">
          <label className="block text-sm font-semibold text-[var(--navy)]">Authenticator code
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" className="mt-1 min-h-11 w-full rounded-xl border border-stone-300 px-3" />
          </label>
          <button type="button" onClick={() => void post("disable")} className="min-h-11 rounded-xl border border-stone-300 px-4 text-sm font-semibold text-[var(--navy)]">Turn off</button>
        </div>
      )}
      {note && <p role="alert" className="mt-3 text-sm text-red-800">{note}</p>}
    </section>
  );
}
