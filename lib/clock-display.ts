/** Rewrite visible clock times to the saved 12/24-hour display setting (G26). */

export type ClockPref = "auto" | "12" | "24";

const CLOCK = /(?<!\d)(\d{1,2}):([0-5]\d)(?:\s*([AaPp])\.?[Mm]\.?)?(?!\d)/g;

export function wantsHour12(pref: ClockPref, lang: string): boolean {
  if (pref === "12") return true;
  if (pref === "24") return false;
  return (lang || "en").slice(0, 2).toLowerCase() === "en";
}

function to12(hour: number, minute: string): string {
  const suffix = hour < 12 ? "AM" : "PM";
  return `${hour % 12 || 12}:${minute} ${suffix}`;
}

function to24(hour: number, minute: string): string {
  return `${String(hour).padStart(2, "0")}:${minute}`;
}

/** Convert clock times inside a string. Times that are not clocks are left alone. */
export function rewriteClockText(text: string, hour12: boolean): string {
  return text.replace(CLOCK, (whole, hRaw: string, minute: string, meridiem: string | undefined) => {
    let hour = Number(hRaw);
    if (meridiem) {
      if (hour < 1 || hour > 12) return whole;
      const pm = meridiem.toLowerCase() === "p";
      hour = hour % 12 + (pm ? 12 : 0);
    } else if (hour > 23) {
      return whole;
    }
    const next = hour12 ? to12(hour, minute) : to24(hour, minute);
    return next === whole ? whole : next;
  });
}

const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "NOSCRIPT", "CODE"]);

export function applyClockPreference(root: ParentNode = document.body) {
  if (typeof document === "undefined") return;
  const pref = (document.documentElement.getAttribute("data-wg-clock") || "auto") as ClockPref;
  const lang = document.documentElement.lang || "en";
  const hour12 = wantsHour12(pref === "12" || pref === "24" ? pref : "auto", lang);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  for (const node of nodes) {
    const parent = node.parentElement;
    if (!parent || SKIP.has(parent.tagName) || parent.closest("input, textarea, [contenteditable='true']")) continue;
    const value = node.nodeValue ?? "";
    if (!value.includes(":")) continue;
    const next = rewriteClockText(value, hour12);
    if (next !== value) node.nodeValue = next;
  }
}
