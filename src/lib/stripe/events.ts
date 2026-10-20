import { and, eq, desc, sql, inArray, gte } from "drizzle-orm";
import { db } from "@/db";
import {
  invoices, paymentFailures, dunningEvents, dunningRules, stripeEvents, customers, plansBilling, stripeConnections,
} from "@/db/schema";
import { classifyDecline } from "./classify";
import { notifyOrg } from "@/lib/notify/dispatch";

/** Days between our dunning send and payment for the recovery to count as ours. */
export const ATTRIBUTION_WINDOW_DAYS = 14;

function planFromPriceId(priceId?: string): string | null {
  if (!priceId) return null;
  if (priceId && priceId === process.env.STRIPE_PRICE_STARTER) return "starter";
  if (priceId === process.env.STRIPE_PRICE_GROWTH) return "growth";
  if (priceId === process.env.STRIPE_PRICE_SCALE) return "scale";
  return null;
}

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
      // Attribute recovery: our_flow only if a dunning email was sent within the
      // attribution window before payment; otherwise stripe_auto. Prevents claiming
      // invoices the customer would have paid anyway.
      const attrCutoff = new Date(Date.now() - ATTRIBUTION_WINDOW_DAYS * 86_400_000);
      const [sentEvent] = await db
        .select({ id: dunningEvents.id })
        .from(dunningEvents)
        .where(and(
          eq(dunningEvents.invoiceId, inv.id),
          eq(dunningEvents.status, "sent"),
          gte(dunningEvents.sentAt, attrCutoff),
        ))
        .limit(1);
      const resolution = sentEvent ? "our_flow" : "stripe_auto";
      await db
        .update(paymentFailures)
        .set({ resolvedAt: new Date(), resolution })
        .where(and(eq(paymentFailures.invoiceId, inv.id), sql`${paymentFailures.resolvedAt} is null`));
      // Path B: recovery win notification to the paying user
      {
        const [conn] = await db.select({ orgId: stripeConnections.orgId }).from(stripeConnections).where(eq(stripeConnections.id, inv.connectionId)).limit(1);
        if (conn) {
          await notifyOrg(conn.orgId, "ChargeRecover: invoice paid", `Invoice ${inv.stripeInvoiceId} was paid (${resolution === "our_flow" ? "after your follow-up" : "Stripe auto-retry"}).`);
        }
      }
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
      // Gradual delegation auto-revoke: a dispute means trust is broken — put every
      // rule of this org back under human approval before anything else sends.
      const [disputedInv] = await db.select({ connectionId: invoices.connectionId }).from(invoices).where(eq(invoices.stripeInvoiceId, invId)).limit(1);
      if (disputedInv) {
        const [disputedConn] = await db.select({ orgId: stripeConnections.orgId }).from(stripeConnections).where(eq(stripeConnections.id, disputedInv.connectionId)).limit(1);
        if (disputedConn) {
          await db.update(dunningRules).set({ requireApproval: true }).where(eq(dunningRules.orgId, disputedConn.orgId));
        }
      }
      return { ok: true, handled: "charge.dispute.created", detail: "delegation revoked" };
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const sub = obj as {
        id?: string; status?: string; current_period_end?: number;
        metadata?: Record<string, unknown>;
        items?: { data?: { price?: { id?: string } }[] };
      };
      if (!sub.id) return { ok: false, detail: "missing subscription id" };
      // Locate the billing row: metadata.userId (set at Checkout) first, then sub id.
      let row: typeof plansBilling.$inferSelect | undefined;
      const metaUserId = typeof sub.metadata?.userId === "string" ? sub.metadata.userId : null;
      if (metaUserId) {
        [row] = await db.select().from(plansBilling).where(eq(plansBilling.userId, metaUserId)).limit(1);
      }
      if (!row) {
        [row] = await db.select().from(plansBilling).where(eq(plansBilling.stripeSubscriptionId, sub.id)).limit(1);
      }
      if (!row && !metaUserId) return { ok: true, handled: event.type, detail: "no matching billing row" };

      const statusMap: Record<string, "active" | "canceled" | "past_due"> = {
        trialing: "active", active: "active", past_due: "past_due", unpaid: "past_due", canceled: "canceled",
      };
      const nextStatus = sub.status ? statusMap[sub.status] : undefined;
      const periodEnd = typeof sub.current_period_end === "number" ? new Date(sub.current_period_end * 1000) : undefined;
      const values: Partial<typeof plansBilling.$inferInsert> = { stripeSubscriptionId: sub.id };
      if (nextStatus) values.status = nextStatus;
      if (periodEnd) values.currentPeriodEnd = periodEnd;
      if (event.type !== "customer.subscription.deleted") {
        const priceId = sub.items?.data?.[0]?.price?.id;
        const plan = planFromPriceId(priceId);
        if (plan) values.plan = plan;
      }
      if (row) {
        await db.update(plansBilling).set(values).where(eq(plansBilling.id, row.id));
      } else if (metaUserId) {
        await db.insert(plansBilling).values({ userId: metaUserId, plan: values.plan ?? "growth", status: values.status ?? "active", ...values });
      }
      return { ok: true, handled: event.type };
    }
    default:
      return { ok: true, handled: event.type, detail: "ignored" };
  }
}

export async function recentEventLog(limit = 8) {
  return db.select().from(stripeEvents).orderBy(desc(stripeEvents.receivedAt)).limit(limit);
}








