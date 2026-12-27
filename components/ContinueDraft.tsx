"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { GUEST_TRIP_KEY } from "@/lib/guest-trip";

/** Returning visitors see the draft already saved in this browser. */
export default function ContinueDraft() {
  const [name, setName] = useState("");
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(GUEST_TRIP_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { title?: string };
      const title = saved.title?.trim();
      if (title) setName(title);
      else setName("your draft");
    } catch {
      /* storage unavailable */
    }
  }, []);
  if (!name) return null;
  return (
    <Link href="/itinerary" className="mt-4 inline-flex min-h-12 items-center rounded-xl border border-[#1F5C3C] bg-[#E3F2E8] px-4 text-sm font-semibold text-[#1F5C3C]">
      Continue your draft · {name}
    </Link>
  );
}
