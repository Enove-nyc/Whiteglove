"use client";

import { useEffect, useState } from "react";

const KEY = "wg-reminder-settings";
const TYPES = [
  ["checkin", "Check-in"],
  ["hotel", "Hotel"],
  ["daily", "Daily summary"],
  ["leave", "Leave by"],
] as const;

/** F-036: reminder switches by type, kept on this device. */
export default function ReminderSettingsCard() {
  const [on, setOn] = useState<Record<string, boolean>>({ checkin: true, hotel: true, daily: true, leave: true });
  useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) setOn({ checkin: true, hotel: true, daily: true, leave: true, ...JSON.parse(raw) });
    } catch { /* storage blocked */ }
  }, []);
  function toggle(id: string) {
    setOn((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
      return next;
    });
  }
  return (
    <section className="mt-6 rounded-2xl border border-stone-200 bg-white p-5" data-testid="reminder-settings">
      <h2 className="text-lg font-semibold">Reminders</h2>
      <div className="mt-3 flex flex-wrap gap-2">
        {TYPES.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={on[id] !== false} onClick={() => toggle(id)} className={"min-h-11 rounded-full border px-4 text-sm font-semibold " + (on[id] !== false ? "border-[var(--navy)] bg-[var(--navy)] text-white" : "border-stone-300 text-stone-600")}>
            {label}
          </button>
        ))}
      </div>
    </section>
  );
}
