/** Shared trip estimates and actual spending. No payment credentials or personal balances. */
export type TripExpense = { id: string; label: string; currency: string; estimated: number; actual: number };
export const BUDGET_CURRENCIES = ["USD","EUR","GBP","ILS","CAD","CHF","AUD","JPY","MXN","AED"] as const;
export function normalizeTripBudget(value: unknown): TripExpense[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0,100).flatMap(row => {
    if (!row || typeof row !== "object" || typeof row.id !== "string" || typeof row.label !== "string" || !(BUDGET_CURRENCIES as readonly string[]).includes(row.currency)) return [];
    const amount = (n: unknown) => typeof n === "number" && Number.isFinite(n) ? Math.round(Math.max(0, Math.min(n, 100000000)) * 100) / 100 : 0;
    return [{id: row.id.slice(0,100), label: row.label.slice(0,150), currency: row.currency, estimated: amount(row.estimated), actual: amount(row.actual)}];
  });
}
export function budgetTotals(rows: readonly TripExpense[]) {
  const totals = new Map<string, {estimated: number; actual: number}>();
  for (const row of normalizeTripBudget(rows)) {
    const current = totals.get(row.currency) ?? {estimated: 0, actual: 0};
    current.estimated += Math.round(row.estimated * 100);
    current.actual += Math.round(row.actual * 100);
    totals.set(row.currency,current);
  }
  return Array.from(totals, ([currency, total]) => ({currency, estimated: total.estimated / 100, actual: total.actual / 100}));
}
