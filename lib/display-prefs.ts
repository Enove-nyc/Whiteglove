/** Display settings kept in this browser (G2). */
export type DisplayPrefs = {
  theme: "light" | "dark" | "system";
  text: "normal" | "large" | "larger";
  clock: "auto" | "12" | "24";
  units: "auto" | "mi" | "km";
  temp: "auto" | "f" | "c";
  dates: "auto" | "mdy" | "dmy";
  currency: string;
};

export const DISPLAY_PREFS_KEY = "wg-display-prefs";

export const DEFAULT_DISPLAY_PREFS: DisplayPrefs = {
  theme: "light",
  text: "normal",
  clock: "auto",
  units: "auto",
  temp: "auto",
  dates: "auto",
  currency: "USD",
};

export function readDisplayPrefs(): DisplayPrefs {
  if (typeof localStorage === "undefined") return { ...DEFAULT_DISPLAY_PREFS };
  try {
    const raw = localStorage.getItem(DISPLAY_PREFS_KEY);
    if (!raw) return { ...DEFAULT_DISPLAY_PREFS };
    return { ...DEFAULT_DISPLAY_PREFS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_DISPLAY_PREFS };
  }
}

export function applyDisplayPrefs(prefs: DisplayPrefs = readDisplayPrefs()) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const dark = prefs.theme === "dark" || (prefs.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  if (dark) root.setAttribute("data-theme", "dark");
  else root.removeAttribute("data-theme");
  if (prefs.text === "normal") root.removeAttribute("data-wg-text");
  else root.setAttribute("data-wg-text", prefs.text);
  root.setAttribute("data-wg-clock", prefs.clock);
  root.setAttribute("data-wg-units", prefs.units);
  root.setAttribute("data-wg-temp", prefs.temp);
  root.setAttribute("data-wg-dates", prefs.dates);
  root.setAttribute("data-wg-currency", prefs.currency || "USD");
}

export function saveDisplayPrefs(prefs: DisplayPrefs) {
  localStorage.setItem(DISPLAY_PREFS_KEY, JSON.stringify(prefs));
  applyDisplayPrefs(prefs);
}
