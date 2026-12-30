"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { GUEST_TRIP_KEY } from "@/lib/guest-trip";

const DISMISS_KEY = "wg-continue-dismissed";

/** Returning visitors see the draft already saved in this browser. */
export default function ContinueDraft() {
  const [name, setName] = useState("");
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(GUEST_TRIP_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { title?: string };
      const title = saved.title?.trim() || "your draft";
      if (window.localStorage.getItem(DISMISS_KEY) === title) return;
      setName(title);
    } catch {
      /* storage unavailable */
    }
  }, []);
  if (!name) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <Link href="/itinerary" className="inline-flex min-h-12 items-center rounded-xl border border-[#E8DCCB] bg-[#F3E2D8] px-4 text-sm font-semibold text-[#9A4529]">
        Continue your draft · {name}
      </Link>
      <span className="text-xs text-slate-600">Saved in this browser</span>
      <button
        type="button"
        className="inline-flex min-h-11 items-center px-2 text-sm font-semibold underline"
        onClick={() => {
          try { window.localStorage.setItem(DISMISS_KEY, name); } catch { /* ignore */ }
          setName("");
        }}
      >
        Dismiss
      </button>
    </div>
  );
}
