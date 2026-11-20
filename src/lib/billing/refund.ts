import type { Cycle } from "@/lib/billing/catalog";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import type { DbExecutor } from "@/db/executor";
import { billingTransactions, entitlementSegments } from "@/db/schema";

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
  | { eligible: false; reason: "not_long_term" | "already_used" | "not_active" | "outside_first_term" };

export async function firstLongTermPayment(userId: string, executor: DbExecutor = db) {
  const [payment] = await executor.select({
    transactionId: billingTransactions.transactionId,
    paidAt: billingTransactions.paidAt,
    createdAt: billingTransactions.createdAt,
    validUntil: entitlementSegments.validUntil,
  }).from(entitlementSegments).innerJoin(billingTransactions, and(
    eq(billingTransactions.userId, entitlementSegments.userId),
    eq(billingTransactions.transactionId, entitlementSegments.reference),
    eq(billingTransactions.provider, "creem"),
  )).where(and(
    eq(entitlementSegments.userId, userId),
    eq(entitlementSegments.source, "payment"),
    inArray(entitlementSegments.cycle, ["quarter", "year"]),
  )).orderBy(asc(entitlementSegments.validFrom)).limit(1);
  return payment ?? null;
}

export async function getRefundEligibility(userId: string, input: RefundEligibilityInput, now = new Date()): Promise<RefundEligibility> {
  const basic = isRefundEligible(input);
  if (!basic.eligible) return basic;
  const first = await firstLongTermPayment(userId);
  const start = first && (first.paidAt ?? first.createdAt);
  if (!start || !first.validUntil || first.validUntil <= now
    || now < start || now.getTime() - start.getTime() >= 30 * 86_400_000) {
    return { eligible: false, reason: "outside_first_term" };
  }
  return basic;
}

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
