"use client";

import { useEffect, useState } from "react";
import { readDisplayPrefs } from "@/lib/display-prefs";

export default function HomeCurrencyTotal({ amountCents, currency }: { amountCents: number; currency: string }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const home = (readDisplayPrefs().currency || "USD").toUpperCase();
    const from = (currency || "USD").toUpperCase();
    if (!/^[A-Z]{3}$/.test(home) || !/^[A-Z]{3}$/.test(from) || home === from) {
      setText("");
      return;
    }
    const amount = amountCents / 100;
    let active = true;
    fetch("/api/currency?" + new URLSearchParams({ amount: String(amount), from, to: home }).toString(), { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((data: { converted?: number } | null) => {
        if (!active || typeof data?.converted !== "number") return;
        setText("About " + data.converted.toFixed(2) + " " + home + " in your display currency");
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [amountCents, currency]);
  if (!text) return null;
  return <span className="text-xs text-stone-600">{text}</span>;
}
