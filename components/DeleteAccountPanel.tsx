"use client";

import { useState } from "react";

type Preview = {
  willDelete: { chatMessages: number; photosAndVoiceNotes: number; trips?: number; pushTokens: boolean; tripSignIns: boolean; supportMessages?: number; account: boolean };
  confirmToken: string;
};

/**
 * Two steps, wired to POST /api/account/delete-data: first see what will be
 * deleted, then type DELETE to confirm. Every failure is shown.
 */
export default function DeleteAccountPanel({ email }: { email: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function call(body: Record<string, unknown>) {
    const response = await fetch("/api/account/delete-data", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error((data as { error?: string }).error || "Something went wrong. Nothing was deleted; please try again.");
    return data;
  }

  async function review() {
    setBusy(true); setError("");
    try { setPreview(await call({ step: "preview", scope: "everything" }) as Preview); }
    catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); }
    finally { setBusy(false); }
  }

  async function confirm() {
    if (!preview || typed !== "DELETE") return;
    setBusy(true); setError("");
    try { await call({ step: "confirm", scope: "everything", confirm: "DELETE", confirmToken: preview.confirmToken }); setDone(true); }
    catch (e) { setError(e instanceof Error ? e.message : "Something went wrong."); setPreview(null); setTyped(""); }
    finally { setBusy(false); }
  }

  if (done) return <p role="status" className="rounded-2xl bg-white p-4 font-semibold text-[var(--navy)]">Your account and its data were deleted. You&rsquo;re signed out.</p>;
  return (
    <div className="space-y-4">
      <p>Signed in as <strong>{email}</strong>.</p>
      {error ? <p role="alert" className="rounded-xl bg-white p-3 text-sm text-red-800">{error}</p> : null}
      {!preview ? (
        <button type="button" onClick={() => void review()} disabled={busy} className="inline-flex min-h-11 items-center rounded-full bg-[var(--navy)] px-6 font-semibold text-white disabled:opacity-50">
          {busy ? "Checking…" : "Review what will be deleted"}
        </button>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void confirm(); }} className="space-y-3 rounded-2xl border border-[var(--gold-light)] bg-white p-5">
          <p className="font-semibold text-[var(--navy)]">This will permanently delete:</p>
          <ul className="list-disc space-y-1 pl-6">
            {preview.willDelete.account ? <li>Your account ({email}) and everything saved in it</li> : null}
            {preview.willDelete.chatMessages ? <li>{preview.willDelete.chatMessages} messages you sent on {preview.willDelete.trips ?? 1} trip(s), including {preview.willDelete.photosAndVoiceNotes} photos and voice notes</li> : null}
            {preview.willDelete.pushTokens ? <li>Your notification settings and phone push tokens</li> : null}
            {preview.willDelete.tripSignIns ? <li>Your sign-ins to these trips</li> : null}
            {preview.willDelete.supportMessages ? <li>{preview.willDelete.supportMessages} message(s) you sent to support, with any photos</li> : null}
          </ul>
          <label htmlFor="delete-confirm" className="block text-sm font-semibold">Type DELETE to confirm</label>
          <input id="delete-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="min-h-11 w-full max-w-xs rounded-xl border border-stone-300 px-3" />
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={busy || typed !== "DELETE"} className="inline-flex min-h-11 items-center rounded-full bg-red-800 px-6 font-semibold text-white disabled:opacity-50">{busy ? "Deleting…" : "Delete permanently"}</button>
            <button type="button" onClick={() => { setPreview(null); setTyped(""); }} disabled={busy} className="min-h-11 px-3 underline">Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}
