"use client";

import { useEffect, useState } from "react";
import { DEFAULT_DISPLAY_PREFS, readDisplayPrefs, saveDisplayPrefs, type DisplayPrefs } from "@/lib/display-prefs";

const CURRENCIES = ["USD", "EUR", "GBP", "ILS", "CAD"];

/** Units, clock, date order, currency, dark mode and text size. */
export default function DisplaySettings() {
  const [prefs, setPrefs] = useState<DisplayPrefs>(DEFAULT_DISPLAY_PREFS);
  useEffect(() => { setPrefs(readDisplayPrefs()); }, []);
  function update(patch: Partial<DisplayPrefs>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveDisplayPrefs(next);
  }
  const row = "flex flex-wrap items-center justify-between gap-3 border-b border-[var(--gold-light)] py-3";
  const select = "min-h-11 rounded-lg border border-[var(--gold-light)] bg-white px-3 text-sm text-[var(--navy)]";
  return (
    <section aria-labelledby="display-settings-heading" className="mt-8">
      <h2 id="display-settings-heading" className="font-[family-name:var(--font-display)] text-3xl text-[var(--navy)]">Display</h2>
      <div className={row}>
        <label htmlFor="wg-theme">Theme</label>
        <select id="wg-theme" className={select} value={prefs.theme} onChange={(e) => update({ theme: e.target.value as DisplayPrefs["theme"] })}>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
          <option value="system">System</option>
        </select>
      </div>
      <div className={row}>
        <label htmlFor="wg-text">Text size</label>
        <select id="wg-text" className={select} value={prefs.text} onChange={(e) => update({ text: e.target.value as DisplayPrefs["text"] })}>
          <option value="normal">Normal</option>
          <option value="large">Large</option>
          <option value="larger">Larger</option>
        </select>
      </div>
      <div className={row}>
        <label htmlFor="wg-clock">Clock</label>
        <select id="wg-clock" className={select} value={prefs.clock} onChange={(e) => update({ clock: e.target.value as DisplayPrefs["clock"] })}>
          <option value="auto">Automatic</option>
          <option value="12">12-hour</option>
          <option value="24">24-hour</option>
        </select>
      </div>
      <div className={row}>
        <label htmlFor="wg-units">Units</label>
        <select id="wg-units" className={select} value={prefs.units} onChange={(e) => update({ units: e.target.value as DisplayPrefs["units"] })}>
          <option value="auto">Automatic</option>
          <option value="mi">Miles</option>
          <option value="km">Kilometers</option>
        </select>
      </div>
      <div className={row}>
        <label htmlFor="wg-temp">Temperature</label>
        <select id="wg-temp" className={select} value={prefs.temp ?? "auto"} onChange={(e) => update({ temp: e.target.value as DisplayPrefs["temp"] })}>
          <option value="auto">Automatic</option>
          <option value="f">°F</option>
          <option value="c">°C</option>
        </select>
      </div>
      <div className={row}>
        <label htmlFor="wg-dates">Date order</label>
        <select id="wg-dates" className={select} value={prefs.dates} onChange={(e) => update({ dates: e.target.value as DisplayPrefs["dates"] })}>
          <option value="auto">Automatic</option>
          <option value="mdy">Month / day / year</option>
          <option value="dmy">Day / month / year</option>
        </select>
      </div>
      <div className={row}>
        <label htmlFor="wg-currency">Currency</label>
        <select id="wg-currency" className={select} value={prefs.currency} onChange={(e) => update({ currency: e.target.value })}>
          {CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
        </select>
      </div>
    </section>
  );
}
