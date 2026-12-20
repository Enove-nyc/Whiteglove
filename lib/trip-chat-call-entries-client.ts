/**
 * The website's chat draws call-history rows (kind "call"), so every chat request it makes asks for them. The server
 * (lib/trip-chat-call-entries.ts wantsCallEntries) hands them only to a client that sends this header. The unread-dot
 * "peek" does not send it, so a finished call never lights the Messages dot.
 */
export const CALL_ENTRIES_HEADER = { "X-WGI-Call-Entries": "1" } as const;
