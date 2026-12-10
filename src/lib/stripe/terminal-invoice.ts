import { and, eq, gte, lte, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import type { DbExecutor } from "@/db/executor";
import { dunningEvents, emailDeliveries, invoices, paymentFailures } from "@/db/schema";

/** Shared terminal projection for webhook delivery and periodic reconciliation. */
export async function settleTerminalInvoice(
  invoiceId: string, status: string, paidAt: Date | null,
  executor: DbExecutor = db, preserveStripeAmounts = false,
): Promise<"our_flow" | "stripe_auto"> {
  const resolvedAt = paidAt ?? new Date();
  let resolution: "our_flow" | "stripe_auto" = "stripe_auto";
  if (status === "paid") {
    const [delivery] = await executor.select({ id: emailDeliveries.id }).from(emailDeliveries)
      .innerJoin(dunningEvents, eq(dunningEvents.id, emailDeliveries.eventId))
      .where(and(eq(dunningEvents.invoiceId, invoiceId), eq(emailDeliveries.status, "sent"),
        gte(emailDeliveries.sentAt, new Date(resolvedAt.getTime() - 14 * 86_400_000)), lte(emailDeliveries.sentAt, resolvedAt))).limit(1);
    resolution = delivery ? "our_flow" : "stripe_auto";
    if (!preserveStripeAmounts) {
      await executor.update(invoices).set({ paidAt: resolvedAt, amountRemaining: 0 }).where(eq(invoices.id, invoiceId));
    }
  }
  await executor.update(paymentFailures).set({ resolvedAt, resolution: status === "paid" ? resolution : status })
    .where(and(eq(paymentFailures.invoiceId, invoiceId), isNull(paymentFailures.resolvedAt)));
  await executor.update(dunningEvents).set({ status: "skipped", cancelReason: `invoice_${status}`, lockedUntil: null })
    .where(and(eq(dunningEvents.invoiceId, invoiceId), inArray(dunningEvents.status, ["pending", "approved", "awaiting_approval", "paused", "failed", "partially_sent"])));
  return resolution;
}
