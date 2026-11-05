import type { Cycle } from "@/lib/billing/catalog";

/**
 * Refund policy for quarterly/annual terms.
 *
 * The 30-day full-refund window exists once per account, on the FIRST
 * quarterly/annual payment. Upgrading mid-term starts a new period and is a
 * second long-term payment, so it must not reopen the window — otherwise a
 * customer could subscribe, upgrade, refund, and repeat.
 */

export interface RefundEligibilityInput {
  plan: string | null;
  billingCycle: string | null;
  status: string | null;
  firstTermRefundUsedAt: Date | null;
}

export type RefundEligibility =
  | { eligible: true }
  | { eligible: false; reason: "not_long_term" | "already_used" | "not_active" };

export function isRefundEligible(input: RefundEligibilityInput): RefundEligibility {
  const cycle = input.billingCycle as Cycle | null;
  if (cycle !== "quarter" && cycle !== "year") return { eligible: false, reason: "not_long_term" };
  if (!["active", "trialing", "past_due"].includes(input.status ?? "")) {
    return { eligible: false, reason: "not_active" };
  }
  if (!input.plan || !["starter", "growth", "scale"].includes(input.plan)) {
    return { eligible: false, reason: "not_active" };
  }
  if (input.firstTermRefundUsedAt) return { eligible: false, reason: "already_used" };
  return { eligible: true };
}
