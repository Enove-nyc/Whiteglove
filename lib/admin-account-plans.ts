import type { AccountPlan } from "@/lib/account-plans";

/** Current admin choices. Stored legacy keys remain readable for existing accounts. */
export const ADMIN_ACCOUNT_PLANS = ["free", "pro"] as const;
export const ADMIN_ACCOUNT_LABELS: Record<AccountPlan, string> = {
  free: "Regular", pro: "Pro", one_trip: "Legacy trip pass", starter: "Legacy plan",
};
export function isAdminAccountPlan(value: unknown): value is (typeof ADMIN_ACCOUNT_PLANS)[number] {
  return value === "free" || value === "pro";
}
