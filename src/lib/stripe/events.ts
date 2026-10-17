import { and, eq, desc, sql, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  invoices, paymentFailures, dunningEvents, stripeEvents, customers,
} from "@/db/schema";
import { classifyDecline } from "./classify";

export interface StripeEventInput {
  id: string;
  type: string;
  account: string;
  data: { object: Record<string, unknown> };
}

export interface EventResult {
  ok: boolean;
  duplicate?: boolean;
  handled?: string;
  detail?: string;
}

/**
 * Shared webhook event processor. Idempotent by event.id (stripe_events table).
 * Used by /api/webhooks/stripe/connect (live) and the dev "simulate" button (mock).
 */
export async function handleStripeEvent(event: StripeEventInput): Promise<EventResult> {
  const inserted = await db
    .insert(stripeEvents)
    .values({ eventId: event.id, type: event.type })
    .onConflictDoNothing()
    .returning({ id: stripeEvents.id });
  if (inserted.length === 0) return { ok: false, duplicate: true };

  const obj = event.data.object;
  const invoiceStripeId = typeof obj.id === "string" ? obj.id : null;

  switch (event.type) {
    case "invoice.paid": {
      if (!invoiceStripeId) return { ok: false, detail: "missing invoice id" };
      const [inv] = await db.select().from(invoices).where(eq(invoices.stripeInvoiceId, invoiceStripeId));
      if (!inv) return { ok: false, detail: "unknown invoice" };
      await db
        .update(invoices)
        .set({ status: "paid", paidAt: new Date(), amountPaid: typeof obj.amount_paid === "number" ? obj.amount_paid : inv.amountDue })
        .where(eq(invoices.id, inv.id));
      // Attribute recovery: our_flow if we already sent a dunning email, else stripe_auto
      const sentEvents = await db
        .select({ id: dunningEvents.id })
        .from(dunningEvents)
        .where(and(eq(dunningEvents.invoiceId, inv.id), eq(dunningEvents.status, "sent")))
        .limit(1);
      const resolution = sentEvents.length > 0 ? "our_flow" : "stripe_auto";
      await db
        .update(paymentFailures)
        .set({ resolvedAt: new Date(), resolution })
        .where(and(eq(paymentFailures.invoiceId, inv.id), sql`${paymentFailures.resolvedAt} is null`));
      // Stop scheduled dunning for this invoice
      await db
        .update(dunningEvents)
        .set({ status: "skipped" })
        .where(and(eq(dunningEvents.invoiceId, inv.id), inArray(dunningEvents.status, ["pending", "awaiting_approval", "paused"])));
      return { ok: true, handled: "invoice.paid", detail: `resolution=${resolution}` };
    }
    case "invoice.payment_failed": {
      if (!invoiceStripeId) return { ok: false, detail: "missing invoice id" };
      const [inv] = await db.select().from(invoices).where(eq(invoices.stripeInvoiceId, invoiceStripeId));
      if (!inv) return { ok: false, detail: "unknown invoice" };
      const declineCode = typeof obj.decline_code === "string" ? obj.decline_code : null;
      await db.insert(paymentFailures).values({
        connectionId: inv.connectionId,
        invoiceId: inv.id,
        declineCode,
        failureCategory: classifyDecline(declineCode),
      });
      return { ok: true, handled: "invoice.payment_failed", detail: `category=${classifyDecline(declineCode)}` };
    }
    case "invoice.voided":
    case "invoice.marked_uncollectible": {
      if (!invoiceStripeId) return { ok: false, detail: "missing invoice id" };
      const status = event.type === "invoice.voided" ? "void" : "uncollectible";
      await db.update(invoices).set({ status }).where(eq(invoices.stripeInvoiceId, invoiceStripeId));
      await db
        .update(dunningEvents)
        .set({ status: "skipped" })
        .where(and(
          eq(dunningEvents.status, "awaiting_approval"),
          sql`${dunningEvents.invoiceId} in (select id from invoices where stripe_invoice_id = ${invoiceStripeId})`
        ));
      return { ok: true, handled: event.type };
    }
    case "charge.dispute.created": {
      const invId = typeof obj.invoice === "string" ? obj.invoice : null;
      if (!invId) return { ok: false, detail: "missing invoice ref" };
      await db.update(invoices).set({ disputeOpen: true }).where(eq(invoices.stripeInvoiceId, invId));
      return { ok: true, handled: "charge.dispute.created" };
    }
    default:
      return { ok: true, handled: event.type, detail: "ignored" };
  }
}

export async function recentEventLog(limit = 8) {
  return db.select().from(stripeEvents).orderBy(desc(stripeEvents.receivedAt)).limit(limit);
}
