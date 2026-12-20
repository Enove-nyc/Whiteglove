/**
 * Search, price, and book one Duffel test order.
 *
 *   DUFFEL_TEST_ACCESS_TOKEN=duffel_test_... npx tsx scripts/duffel-test-smoke.ts
 *
 * Reads only DUFFEL_TEST_ACCESS_TOKEN. A live token, or a missing one, exits
 * before any request to Duffel. The token is never printed.
 */

import { formatDuffelSmokeReport, redactDuffelSecrets, runDuffelTestSmoke } from "../lib/duffel-smoke";

async function main() {
  const report = await runDuffelTestSmoke(process.env.DUFFEL_TEST_ACCESS_TOKEN);
  console.log(formatDuffelSmokeReport(report));
  process.exitCode = report.stopped === "confirmed" ? 0 : report.stopped === "refused" ? 2 : 1;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "The smoke test stopped.";
  console.error(redactDuffelSecrets(message));
  process.exitCode = 1;
});
