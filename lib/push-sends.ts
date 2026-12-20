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
