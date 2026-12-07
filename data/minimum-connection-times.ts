// Minimum connection times — the HOOK, not the table.
//
// There is no minimum-connection table in the repo yet, and the free
// AeroDataBox plan cannot be asked for connection risk. Scout #7 will fill this
// in (a small authored table by airport, never a paid feed). Until then it
// answers "not known" for every airport, and data/flight-status-view.ts treats
// "not known" as "say nothing about the connection" rather than guessing.

/** Minutes the airport needs between two flights on one ticket, or null when no table says. */
export function minimumConnectionMinutes(_airport: string): number | null {
  return null;
}
