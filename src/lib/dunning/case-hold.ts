import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import type { DbExecutor } from "@/db/executor";
import { dunningEvents, externalPayments, invoices, receivableCases } from "@/db/schema";

export const CASE_COLLECTION_HOLD = "case_collection_hold";

export async function caseHoldReasons(tx: DbExecutor, invoiceId: string, now = new Date()) {
  const rows = await tx.select({ kind: receivableCases.kind, dueAt: receivableCases.dueAt }).from(receivableCases)
    .where(and(eq(receivableCases.invoiceId, invoiceId), inArray(receivableCases.status, ["active", "open"])));
  const [external] = await tx.select({ id: externalPayments.id }).from(externalPayments)
    .where(and(eq(externalPayments.invoiceId, invoiceId), isNull(externalPayments.stripeInvoicePaymentId),
      inArray(externalPayments.status, ["reported", "pending_reconciliation", "verified"]))).limit(1);
  const reasons = rows.flatMap((row) => row.kind === "internal_hold" && (!row.dueAt || row.dueAt <= now) ? [] :
    [row.kind === "promise" ? "promise_pending" : row.kind === "dispute" ? "customer_dispute_open" : "internal_hold"]);
  if (external) reasons.push("external_payment_pending");
  return reasons;
}

export async function hasLocalCollectionHold(
  invoice: Pick<typeof invoices.$inferSelect, "id" | "promisedPaymentDate">,
  executor: DbExecutor = db,
  now = new Date(),
): Promise<boolean> {
  return Boolean(invoice.promisedPaymentDate && invoice.promisedPaymentDate > now)
    || (await caseHoldReasons(executor, invoice.id, now)).length > 0;
}

/** Caller holds the invoice row lock. Leave recipient and provider ledgers intact. */
export async function invalidateCaseReminders(tx: DbExecutor, invoiceId: string) {
  await tx.update(dunningEvents).set({
    status: "paused",
    cancelReason: sql`case when ${dunningEvents.status} = 'paused'
      then coalesce(${dunningEvents.cancelReason}, ${CASE_COLLECTION_HOLD}) else ${CASE_COLLECTION_HOLD} end`,
    lockedUntil: null, caseReviewRequired: true,
    caseReviewVersion: sql`${dunningEvents.caseReviewVersion} + 1`,
    approvalHash: null, approvedAt: null, approvedBy: null, authorizationId: null,
  }).where(and(eq(dunningEvents.invoiceId, invoiceId), inArray(dunningEvents.status,
    ["pending", "awaiting_approval", "approved", "sending", "failed", "partially_sent", "paused"])));
}
