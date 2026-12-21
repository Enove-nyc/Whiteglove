/**
 * The notification types the server actually sends to the app today, reported
 * as sends in the POST /api/push/register response (docs/server-spec-flight-alerts.md section 3).
 *
 * The app marks every type missing from this list "Not sent yet". Flight alerts
 * ("flight" = boarding, "changes" = delays, gate changes, cancellations) are
 * not sent: Avraham chose option c, no live flight-status alerts. Add them here
 * only once the server really sends them.
 */
export const PUSH_SENDS = ["chat", "update", "call"] as const;

/**
 * app/api/push/register/route.ts answers with this same list, written there as
 * SERVER_PUSH_SENDS rather than imported from here, so this branch and the
 * server push 2.1.11 branch, which both add sends to that route, merge without
 * a conflict. tests/flight-option-c.test.ts checks the two lists are equal.
 */
