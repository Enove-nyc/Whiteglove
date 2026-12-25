/** F-045: small built-in public-holiday labels for a trip day. No external API. */
const FIXED: Record<string, string> = {
  "01-01": "New Year's Day",
  "07-04": "Independence Day",
  "12-25": "Christmas",
  "12-26": "Boxing Day",
};

function nthWeekday(year: number, month1: number, weekday0: number, n: number): number {
  const first = new Date(Date.UTC(year, month1 - 1, 1)).getUTCDay();
  const offset = (weekday0 - first + 7) % 7;
  return 1 + offset + (n - 1) * 7;
}
function lastWeekday(year: number, month1: number, weekday0: number): number {
  const lastDay = new Date(Date.UTC(year, month1, 0)).getUTCDate();
  const lastDow = new Date(Date.UTC(year, month1 - 1, lastDay)).getUTCDay();
  return lastDay - ((lastDow - weekday0 + 7) % 7);
}

export function holidayBadge(isoDate: string | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate ?? "");
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const key = `${m[2]}-${m[3]}`;
  if (FIXED[key]) return FIXED[key];
  if (mo === 1 && d === nthWeekday(y, 1, 1, 3)) return "Martin Luther King Jr. Day";
  if (mo === 5 && d === lastWeekday(y, 5, 1)) return "Memorial Day";
  if (mo === 9 && d === nthWeekday(y, 9, 1, 1)) return "Labor Day";
  if (mo === 11 && d === nthWeekday(y, 11, 4, 4)) return "Thanksgiving";
  return null;
}
