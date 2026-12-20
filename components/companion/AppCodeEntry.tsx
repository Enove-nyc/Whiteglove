"use client";

import { langFromLocation, withKeptLang } from "@/lib/keep-trip-lang";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { tripAppEntryPath } from "@/lib/trip-app-entry";
import { looksLikePersonalCodeInput } from "@/lib/personal-code-shape";

export default function AppCodeEntry({ personalCodes = false }: { personalCodes?: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [busy, startNavigation] = useTransition();
  const [error, setError] = useState(false);

  const [message, setMessage] = useState("");
  async function claimPersonal(value: string) {
    const response = await fetch("/api/trip-identity/claim", { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store", body: JSON.stringify({ code: value }) });
    const data = await response.json().catch(() => ({})) as { openPath?: string; message?: string };
    if (response.ok && data.openPath) { window.location.assign(withKeptLang(data.openPath, langFromLocation())); return; }
    setMessage(data.message || "That code was not recognized."); setError(true);
  }
  function open(event: React.FormEvent) {
    event.preventDefault();
    setMessage("");
    // A personal code (XXXX-XXXX-XX) signs this traveler in; a trip code or link opens the trip as before.
    if (personalCodes && looksLikePersonalCodeInput(code)) { startNavigation(() => claimPersonal(code)); return; }
    const path = tripAppEntryPath(code);
    setError(!path);
    if (path) startNavigation(() => router.push(path));
  }

  return (
    <form onSubmit={open} className="flex flex-col gap-2">
      <label htmlFor="app-code" className="sr-only">
        Trip code or link
      </label>
      <input
        id="app-code"
        value={code}
        onChange={(e) => { setCode(e.target.value); setError(false); }}
        aria-invalid={error || undefined}
        aria-describedby={error ? "app-code-error" : undefined}
        maxLength={512}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="Paste your invitation link or trip code"
        className="min-h-[52px] w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-[#15204A] outline-none focus:border-[#15204A]"
      />
      <button
        type="submit"
        disabled={busy || !code.trim()}
        className="flex min-h-[50px] items-center justify-center rounded-xl bg-[#15204A] px-4 text-base font-semibold text-white disabled:opacity-50"
      >
        {busy ? "Opening…" : "Open trip"}
      </button>
      {error && <p id="app-code-error" role="alert" className="w-full text-sm text-red-800">{message || (personalCodes ? "Enter your personal code, a trip code or a White Glove invitation link." : "Enter a trip code or a White Glove invitation link.")}</p>}
    </form>
  );
}

