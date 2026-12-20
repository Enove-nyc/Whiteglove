import type { ParseCtx } from "./local-parse";

/**
 * 2.1.0 quick add: the instruction and JSON schema, shared by Gemini Nano on the phone and documented for the
 * server (push-ready/server-spec-quick-add.md uses the same text, so both answer in the same shape).
 */
export const QUICK_ADD_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Short name of the plan, in the traveler's language" },
    type: { type: "string", enum: ["sight", "meal", "travel", "rest"] },
    date: { type: "string", description: "YYYY-MM-DD inside the trip, or empty" },
    startTime: { type: "string", description: "HH:MM 24-hour, or empty" },
    endTime: { type: "string", description: "HH:MM 24-hour, or empty" },
    placeQuery: { type: "string", description: "What to search on a map, or empty" },
    notes: { type: "string", description: "Anything else the traveler said, or empty" },
  },
  required: ["title", "type", "date", "startTime", "endTime", "placeQuery", "notes"],
} as const;

export function quickAddPrompt(text: string, ctx: ParseCtx): string {
  return [
    "You turn one short travel note into one itinerary item.",
    "Trip days: " + ctx.start + " to " + ctx.end + ". Today in the trip: " + ctx.today + ". Time zone: " + ctx.timeZone + ". Language: " + ctx.lang + ".",
    "Rules: a weekday means the first such day from today (or from the first trip day) on. Leave date empty if it isn't inside the trip.",
    "Times are 24-hour HH:MM in the trip's time zone. Leave a field empty when the note doesn't say it. Never invent a place, time or price.",
    "Keep the title in the note's language. type is one of sight, meal, travel, rest.",
    "Answer with only this JSON object: {\"title\":\"\",\"type\":\"\",\"date\":\"\",\"startTime\":\"\",\"endTime\":\"\",\"placeQuery\":\"\",\"notes\":\"\"}",
    "Note: " + JSON.stringify(text.slice(0, 300)),
  ].join("\n");
}
