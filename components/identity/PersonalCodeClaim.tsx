"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { langFromLocation, withKeptLang } from "@/lib/keep-trip-lang";

// The code in a /join#c=… link, read once: the hash is cleared right after.
// The language in the address, read before the hash (and query) is cleared from the history.
let capturedLang: string | null | undefined;
let captured: string | null = null;
function codeFromHash(): string {
  if (captured === null) captured = new URLSearchParams(window.location.hash.slice(1)).get("c") ?? "";
  return captured;
}
const noSubscription = () => () => {};

/**
 * Enter a personal code. Used by "Who are you?" (with the picked person and
 * the trip link), by /join#c=CODE (code from the link) and by the /app code
 * box. On success the server sets this traveler's door cookie and we open it.
 */
export default function PersonalCodeClaim({ shareId, memberId, firstName, fromHash = false, autoSubmit = false }: { shareId?: string; memberId?: string; firstName?: string; fromHash?: boolean; autoSubmit?: boolean }) {
  const fromLink = useSyncExternalStore(noSubscription, () => (fromHash ? codeFromHash() : ""), () => "");
  const [typed, setTyped] = useState<string | null>(null);
  const code = typed ?? fromLink;
  const started = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function claim(value: string) {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/trip-identity/claim", { method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ code: value, ...(shareId ? { shareId } : {}), ...(memberId ? { memberId } : {}) }) });
      const data = await response.json().catch(() => ({})) as { openPath?: string; message?: string };
      if (!response.ok || !data.openPath) throw new Error(data.message || "That code was not recognized.");
      window.location.replace(withKeptLang(data.openPath, capturedLang || langFromLocation()));
    } catch (problem) { setError(problem instanceof Error ? problem.message : "That code was not recognized."); setBusy(false); }
  }
  useEffect(() => {
    if (!fromHash || started.current) return;
    started.current = true;
    // The code never reaches server logs; take it out of the history too.
    if (capturedLang === undefined) capturedLang = langFromLocation();
    window.history.replaceState(window.history.state, "", window.location.pathname);
    if (fromLink && autoSubmit) void Promise.resolve().then(() => claim(fromLink));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromHash, autoSubmit, fromLink]);

  return <form onSubmit={(event) => { event.preventDefault(); void claim(code); }} className="mt-4 flex flex-col gap-2">
    <label htmlFor="personal-code" className="text-sm font-semibold text-[#15204A]">{firstName ? `${firstName}, enter your personal code` : "Your personal code"}</label>
    <input id="personal-code" value={code} onChange={(event) => { setTyped(event.target.value); setError(""); }} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} maxLength={14}
      placeholder="XXXX-XXXX-XX" aria-invalid={error ? true : undefined} aria-describedby={error ? "personal-code-error" : undefined}
      className="min-h-[52px] w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-lg tracking-widest text-[#15204A] outline-none focus:border-[#15204A]" />
    <button type="submit" disabled={busy || code.trim().length < 10} className="flex min-h-[50px] items-center justify-center rounded-xl bg-[#15204A] px-4 font-semibold text-white disabled:opacity-50">{busy ? "Opening…" : "Open my trip"}</button>
    {error ? <p id="personal-code-error" role="alert" className="text-sm text-red-800">{error}</p> : null}
    <p className="text-xs leading-5 text-slate-600">The organizer gave each traveler their own code. It keeps you as the same person in the trip chat on every device.</p>
  </form>;
}
