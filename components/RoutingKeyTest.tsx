"use client";

import { useEffect, useState } from "react";

type Result = {
  keySet?: boolean;
  ok?: boolean;
  engine?: string;
  route?: string;
  minutes?: number;
  readable?: string;
  km?: number | null;
  status?: number;
  error?: string;
  advice?: string;
  /** Set when the check passed but the stored value had to be cleaned first. */
  warning?: string;
};

const code = "rounded bg-[var(--cream)] px-1 font-mono text-[12px]";

export default function RoutingKeyTest() {
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    try {
      const res = await fetch("/api/admin/routing-test", { cache: "no-store" });
      setResult(await res.json());
    } catch {
      setResult({ ok: false, error: "Could not reach the server." });
    } finally {
      setBusy(false);
    }
  }

  // THE SAME SHAPE AgencyPanel AND THE REST OF THIS REPO USE. `void run()`
  // entered run() synchronously, and run() opens with setBusy(true) — a
  // setState during the effect, which is a second render before the fetch has
  // even left. The async wrapper means nothing here runs until the microtask,
  // so the first paint is the one React already planned.
  useEffect(() => {
    let active = true;
    (async () => {
      if (active) await run();
    })();
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="border border-[var(--gold-light)] bg-[#FAF8F3] p-6">
      <p className="text-xs font-bold uppercase tracking-[0.17em] text-[var(--gold-ink)]">Driving times</p>
      <h2 className="mt-2 font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Is OpenRouteService working?</h2>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-stone-600">
        This asks OpenRouteService for a real route, Kraków to Leżajsk, and shows what comes back.
        The times are road estimates without live traffic.
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void run()}
          disabled={busy}
          className="min-h-[44px] border border-[var(--navy)] bg-[var(--navy)] px-5 text-xs font-bold uppercase tracking-[0.12em] text-white transition hover:bg-[var(--gold)] hover:border-[var(--gold)] disabled:opacity-60"
        >
          {busy ? "Checking…" : "Check again"}
        </button>
      </div>

      {result && (
        <div
          className={`mt-5 border-l-4 px-4 py-3 text-sm leading-6 ${
            result.ok ? "border-emerald-400 bg-emerald-50 text-emerald-900" : "border-amber-400 bg-amber-50 text-amber-900"
          }`}
        >
          {result.ok ? (
            <>
              <strong>Working.</strong> {result.route} came back as <strong>{result.readable}</strong>
              {result.km ? ` over ${result.km} km` : ""}.
              <p className="mt-2">Planner driving times are OpenRouteService estimates, without live traffic.</p>
              {/* It works, but only because the value was repaired on the way
                  out. Said here so the variable itself gets fixed — otherwise
                  the fault sits there until somebody copies it somewhere the
                  repair does not happen. */}
              {result.warning ? (
                <p className="mt-3 border-l-4 border-amber-400 bg-amber-50 px-3 py-2 text-amber-900">
                  <strong>Worth fixing anyway.</strong> {result.warning}
                </p>
              ) : null}
            </>
          ) : (
            <>
              <strong>{result.keySet === false ? "No key set." : "Not working yet."}</strong>
              {result.status ? ` OpenRouteService returned HTTP ${result.status}.` : ""}
              {result.advice ? <p className="mt-2">{result.advice}</p> : null}
              {result.error ? (
                <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words text-xs">{result.error}</pre>
              ) : null}
            </>
          )}
        </div>
      )}

      <p className="mt-4 text-xs leading-5 text-stone-500">
        The key is <code className={code}>ORS_API_KEY</code>.
      </p>
    </section>
  );
}
