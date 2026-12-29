/**
 * Weekly closing days for places the sample and templates name.
 * Weekdays are 0 = Sunday through 6 = Saturday, in the place's local date.
 */
export type ClosedDays = number[];

const RULES: { match: RegExp; closedDays: ClosedDays; reason: string; openLastSunday?: boolean }[] = [
  { match: /vatican museums/i, closedDays: [0], reason: "The Vatican Museums are closed on Sundays, except the last Sunday of the month.", openLastSunday: true },
  { match: /villa del balbianello/i, closedDays: [1, 3], reason: "Villa del Balbianello is closed on Mondays and Wednesdays." },
  { match: /uffizi/i, closedDays: [1], reason: "The Uffizi Gallery is closed on Mondays." },
];

function weekdayUtc(iso: string): number {
  return new Date(`${iso}T00:00:00Z`).getUTCDay();
}

function isLastSunday(iso: string): boolean {
  if (weekdayUtc(iso) !== 0) return false;
  const date = new Date(`${iso}T00:00:00Z`);
  const next = new Date(date.getTime() + 7 * 86_400_000);
  return next.getUTCMonth() !== date.getUTCMonth();
}

export function closedDaysFor(name: string | undefined): ClosedDays | undefined {
  const rule = RULES.find((row) => row.match.test(name ?? ""));
  return rule ? [...rule.closedDays] : undefined;
}

export function closedDayWarningFor(name: string | undefined, date: string | undefined): { text: string; day: string; reason: string } | undefined {
  if (!name || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
  const rule = RULES.find((row) => row.match.test(name));
  if (!rule) return undefined;
  const day = weekdayUtc(date);
  if (!rule.closedDays.includes(day)) return undefined;
  if (rule.openLastSunday && isLastSunday(date)) return undefined;
  return { text: "Closed that day. " + rule.reason, day: date, reason: rule.reason };
}
