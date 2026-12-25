"use client";

import { useState } from "react";

export default function CurrencyConverter() {
  const [amount, setAmount] = useState("100");
  const [from, setFrom] = useState("USD");
  const [to, setTo] = useState("EUR");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);

  async function convert() {
    setBusy(true);
    setResult("");
    try {
      const response = await fetch("/api/currency?" + new URLSearchParams({ amount, from, to }).toString(), { cache: "no-store" });
      const data = await response.json().catch(() => null) as { converted?: number; error?: string } | null;
      if (!response.ok || typeof data?.converted !== "number") {
        setResult(data?.error || "That conversion is not available right now.");
        return;
      }
      setResult(amount + " " + from.toUpperCase() + " = " + data.converted.toFixed(2) + " " + to.toUpperCase());
    } catch {
      setResult("That conversion is not available right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5">
      <h2 className="text-lg font-semibold">Currency converter</h2>
      <p className="mt-1 text-sm text-stone-600">Rates come from the European Central Bank and are a guide, not a checkout price.</p>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-sm">Amount<input value={amount} onChange={(event) => setAmount(event.target.value)} inputMode="decimal" className="mt-1 block min-h-11 w-28 rounded-lg border border-stone-300 px-2" /></label>
        <label className="text-sm">From<input value={from} onChange={(event) => setFrom(event.target.value)} maxLength={3} className="mt-1 block min-h-11 w-20 rounded-lg border border-stone-300 px-2 uppercase" /></label>
        <label className="text-sm">To<input value={to} onChange={(event) => setTo(event.target.value)} maxLength={3} className="mt-1 block min-h-11 w-20 rounded-lg border border-stone-300 px-2 uppercase" /></label>
        <button type="button" onClick={convert} disabled={busy} className="min-h-11 rounded-lg bg-stone-900 px-4 text-sm font-semibold text-white">{busy ? "Converting…" : "Convert"}</button>
      </div>
      {result && <p className="mt-3 text-sm font-semibold" aria-live="polite">{result}</p>}
    </section>
  );
}
