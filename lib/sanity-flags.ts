import type { CompanionDay } from "@/data/companion-demo";

export type SanityFlag = { id: string; message: string };

function minutes(time: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** F-022: flag times on the same day that go backward or land on the same minute. */
export function sanityFlags(days: CompanionDay[]): SanityFlag[] {
  const flags: SanityFlag[] = [];
  days.forEach((day, dayIndex) => {
    let previous: number | null = null;
    let previousTitle = "";
    day.items.forEach((item, itemIndex) => {
      const now = minutes(item.time);
      if (now == null) return;
      if (previous != null && now < previous) {
        flags.push({
          id: dayIndex + ":" + itemIndex + ":order",
          message: item.title + " is listed after " + previousTitle + ", but its time is earlier.",
        });
      } else if (previous != null && now === previous) {
        flags.push({
          id: dayIndex + ":" + itemIndex + ":same",
          message: item.title + " and " + previousTitle + " are set for the same time.",
        });
      }
      previous = now;
      previousTitle = item.title;
    });
  });
  return flags;
}
