import { and, eq, desc, sql, inArray, isNull, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  invoices, paymentFailures, dunningEvents, dunningRules, stripeEvents, plansBilling, stripeConnections, checkoutSessions,
  users,
} from "@/db/schema";
import { classifyDecline } from "./classify";
import { stripeAccountMatches } from "./account";
import { notifyOrg } from "@/lib/notify/dispatch";
import { enqueueWebhookEvent } from "@/lib/webhooks/dispatch";
import { isProtectedAdminPlan } from "@/lib/plans/access-policy";
import { recordSecurityEvent } from "@/lib/security/events";
import { settleTerminalInvoice } from "./terminal-invoice";

/** Days between our dunning send and payment for the recovery to count as ours. */
export const ATTRIBUTION_WINDOW_DAYS = 14;

export interface StripeEventInput {
  id: string;
  type: string;
  account: string;
  source?: "connect" | "platform" | "mock";
  livemode?: boolean;
  /**
   * Set only by the tenant-specific BYO-Key webhook endpoint after the payload
   * signature was verified with that tenant's own secret. It binds the event to
   * one connection because merchant-owned Stripe webhooks omit `event.account`.
   */
  boundConnectionId?: string;
  data: { object: Record<string, unknown> };
}

export interface EventResult {
  ok: boolean;
  duplicate?: boolean;
  handled?: string;
  detail?: string;
}

async function eventMatchesConnection(event: StripeEventInput, connectionId: string): Promise<boolean> {
  if (event.boundConnectionId) {
    if (event.boundConnectionId !== connectionId) return false;
    if (!event.account) return true;
  }
  const [conn] = await db
    .select({ stripeAccountId: stripeConnections.stripeAccountId })
    .from(stripeConnections)
    .where(eq(stripeConnections.id, connectionId))
    .limit(1);
  return stripeAccountMatches(event.account, conn?.stripeAccountId);
}

/**
 * Shared webhook event processor. Idempotent by event.id (stripe_events table).
 * Used by /api/webhooks/stripe/connect (live) and the dev "simulate" button (mock).
 */
export async function handleStripeEvent(event: StripeEventInput): Promise<EventResult> {
  const inserted = await db
    .insert(stripeEvents)
    .values({
      eventId: event.id,
      type: event.type,
      source: event.source ?? "connect",
      livemode: event.livemode ?? false,
      accountId: event.account || null,
      attempts: 1,
    })
    .onConflictDoNothing()
    .returning({ id: stripeEvents.id });
  if (inserted.length === 0) {
    const [existing] = await db
      .select({
        id: stripeEvents.id,
        processedAt: stripeEvents.processedAt,
        receivedAt: stripeEvents.receivedAt,
        connectionId: stripeEvents.connectionId,
      })
      .from(stripeEvents)
      .where(eq(stripeEvents.eventId, event.id))
      .limit(1);
    if (existing?.processedAt || existing?.connectionId) return { ok: true, duplicate: true, handled: "duplicate" };
    if (!existing) return { ok: false, handled: "ledger_race" };
    // A pre-processing crash leaves processed_at NULL. Let Stripe retry after a
    // short lease instead of permanently acknowledging an unfinished event.
    const [claimed] = await db.update(stripeEvents).set({
      receivedAt: new Date(),
      attempts: sql`${stripeEvents.attempts} + 1`,
    }).where(and(eq(stripeEvents.id, existing.id), isNull(stripeEvents.connectionId),
      isNull(stripeEvents.processedAt), lte(stripeEvents.receivedAt, new Date(Date.now() - 5 * 60_000))))
      .returning({ id: stripeEvents.id });
    if (!claimed) return { ok: false, handled: "processing" };
  }
  const stillLegacy = and(eq(stripeEvents.eventId, event.id), isNull(stripeEvents.connectionId));

  try {
    const result = await processStripeEvent(event);
    if (result.ok) {
      await db.update(stripeEvents).set({
        processedAt: new Date(),
        attempts: sql`${stripeEvents.attempts} + 1`,
      }).where(stillLegacy);
    }
    // Unknown invoices can be an ordering issue (webhook arrives before a
    // reconcile insert). Release the ledger marker so Stripe's retry can heal.
    if (!result.ok) {
      await db.delete(stripeEvents).where(stillLegacy);
    }
    return result;
  } catch (error) {
    // The marker is only a completed-event ledger. If business processing
    // fails, remove it so a Stripe retry can recover instead of being skipped.
    await db.delete(stripeEvents).where(stillLegacy);
    throw error;
  }
}

async function syncBillingSubscription(input: {
  subscriptionId: string;
  customerId: string;
  expectedUserId?: string | null;
  expectedOrgId?: string | null;
  expectedPriceId?: string | null;
}) {
  const { getStripe } = await import("@/lib/stripe/live");
  const stripe = getStripe();
  const sub = await stripe.subscriptions.retrieve(input.subscriptionId, { expand: ["items.data.price"] });
  const subscriptionCustomerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  if (subscriptionCustomerId !== input.customerId) {
    return { ok: false as const, reason: "subscription_customer_mismatch" };
  }
  const priceId = sub.items.data[0]?.price?.id;
  const plan = planFromPriceId(priceId);
  if (!plan) return { ok: false as const, reason: "unknown_price" };
  if (sub.items.data.length !== 1) return { ok: false as const, reason: "unexpected_items" };
  if (input.expectedPriceId && priceId !== input.expectedPriceId) {
    return { ok: false as const, reason: "subscription_price_mismatch" };
  }

  const [ledger] = await db
    .select({
      userId: checkoutSessions.userId,
      orgId: checkoutSessions.orgId,
      stripeCustomerId: checkoutSessions.stripeCustomerId,
      tier: checkoutSessions.tier,
      priceId: checkoutSessions.priceId,
    })
    .from(checkoutSessions)
    .where(eq(checkoutSessions.stripeCustomerId, input.customerId))
    .orderBy(desc(checkoutSessions.createdAt))
    .limit(1);
  const expectedUserId = input.expectedUserId ?? ledger?.userId ?? null;

  let [row] = await db
    .select()
    .from(plansBilling)
    .where(eq(plansBilling.stripeSubscriptionId, input.subscriptionId))
    .limit(1);
  if (!row && expectedUserId) {
    [row] = await db.select().from(plansBilling).where(eq(plansBilling.userId, expectedUserId)).limit(1);
  }
  if (!row) return { ok: false as const, reason: "unknown_billing_row" };
  if (input.expectedUserId && row.userId !== input.expectedUserId) {
    return { ok: false as const, reason: "billing_user_mismatch" };
  }
  if (input.expectedOrgId && ledger?.orgId !== input.expectedOrgId) {
    return { ok: false as const, reason: "billing_org_mismatch" };
  }
  if (ledger && ledger.userId !== row.userId) {
    return { ok: false as const, reason: "checkout_user_mismatch" };
  }
  if (ledger?.priceId && ledger.priceId !== priceId) {
    return { ok: false as const, reason: "checkout_price_mismatch" };
  }
  if (ledger?.tier && ledger.tier !== plan) {
    return { ok: false as const, reason: "checkout_tier_mismatch" };
  }
  if (row.stripeCustomerId && row.stripeCustomerId !== input.customerId) {
    return { ok: false as const, reason: "stored_customer_mismatch" };
  }
  if (row.stripeSubscriptionId && row.stripeSubscriptionId !== input.subscriptionId) {
    return { ok: false as const, reason: "duplicate_subscription" };
  }
  const [owner] = await db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, row.userId))
    .limit(1);
  if (isProtectedAdminPlan(owner?.role)) {
    await recordSecurityEvent({
      type: "billing.admin_plan_protected",
      userId: row.userId,
      metadata: {
        provider: "stripe",
        subscriptionId: input.subscriptionId,
        attemptedPlan: plan,
      },
    });
    return { ok: true as const, userId: row.userId, detail: "admin_plan_protected" };
  }
  const statusMap: Record<string, "trialing" | "active" | "past_due" | "unpaid" | "canceled" | "incomplete" | "incomplete_expired" | "paused"> = {
    trialing: "trialing",
    active: "active",
    past_due: "past_due",
    unpaid: "unpaid",
    canceled: "canceled",
    incomplete: "incomplete",
    incomplete_expired: "incomplete_expired",
    paused: "paused",
  };
  const status = statusMap[sub.status] ?? "read_only";
  const periodEnd = sub.items.data[0]?.current_period_end;
  await db.update(plansBilling).set({
    plan,
    stripeSubscriptionId: sub.id,
    stripeCustomerId: input.customerId,
    stripePriceId: priceId ?? null,
    status,
    currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    pastDueSince: status === "past_due" ? row.pastDueSince ?? new Date() : null,
    lastSyncedAt: new Date(),
  }).where(eq(plansBilling.id, row.id));
  return { ok: true as const, userId: row.userId };
}

async function processStripeEvent(event: StripeEventInput): Promise<EventResult> {
  const obj = event.data.object;
  const invoiceStripeId = typeof obj.id === "string" ? obj.id : null;

  switch (event.type) {
    case "invoice.paid": {
      if (!invoiceStripeId) return { ok: true, handled: event.type, detail: "ignored: missing invoice id" };
      const [inv] = await db.select().from(invoices).where(eq(invoices.stripeInvoiceId, invoiceStripeId));
      if (!inv) return { ok: false, detail: "unknown invoice" };
      if (!(await eventMatchesConnection(event, inv.connectionId))) {
        return { ok: true, handled: event.type, detail: "ignored: account mismatch" };
      }
      const transitions = obj.status_transitions as { paid_at?: number } | undefined;
      const paidAt = transitions?.paid_at ? new Date(transitions.paid_at * 1000) : inv.paidAt ?? new Date();
      await db
        .update(invoices)
        .set({
          status: "paid",
          paidAt,
          amountDue: typeof obj.amount_due === "number" ? obj.amount_due : inv.amountDue,
          amountPaid: typeof obj.amount_paid === "number" ? obj.amount_paid : inv.amountDue,
          amountRemaining: 0,
        })
        .where(eq(invoices.id, inv.id));
      // Legacy classification: our_flow if a dunning email was sent within the
      // observation window before payment; otherwise stripe_auto.

      const resolution = await settleTerminalInvoice(inv.id, "paid", paidAt);
      // Path B: recovery win notification to the paying user
      {
        const [conn] = await db.select({ orgId: stripeConnections.orgId }).from(stripeConnections).where(eq(stripeConnections.id, inv.connectionId)).limit(1);
        if (conn) {
          await notifyOrg(conn.orgId, "Oweline: invoice paid", `Invoice ${inv.stripeInvoiceId} was paid.`);
          await enqueueWebhookEvent(conn.orgId, "invoice.paid", {
            invoiceId: inv.stripeInvoiceId,
            amountPaid: typeof obj.amount_paid === "number" ? obj.amount_paid : inv.amountDue,
            resolution,
          });
        }
      }
      // Stop scheduled dunning for this invoice
      await db
        .update(dunningEvents)
        .set({ status: "skipped", cancelReason: "invoice_paid", lockedUntil: null })
        .where(and(eq(dunningEvents.invoiceId, inv.id), inArray(dunningEvents.status, ["pending", "approved", "awaiting_approval", "paused"])));
      return { ok: true, handled: "invoice.paid", detail: `resolution=${resolution}` };
    }
    case "invoice.payment_failed": {
      if (!invoiceStripeId) return { ok: true, handled: event.type, detail: "ignored: missing invoice id" };
      const [inv] = await db.select().from(invoices).where(eq(invoices.stripeInvoiceId, invoiceStripeId));
      if (!inv) return { ok: false, detail: "unknown invoice" };
      if (!(await eventMatchesConnection(event, inv.connectionId))) {
        return { ok: true, handled: event.type, detail: "ignored: account mismatch" };
      }
      let declineCode = event.source === "mock" && typeof obj.decline_code === "string" ? obj.decline_code : null;
      if (event.source !== "mock") {
        const [conn] = await db.select().from(stripeConnections).where(eq(stripeConnections.id, inv.connectionId)).limit(1);
        if (!conn) return { ok: false, detail: "unknown connection" };
        const { connectionClient } = await import("./live");
        const { invoicePaymentContext } = await import("./payment-context");
        const { stripe, requestOptions } = connectionClient(conn);
        const context = await invoicePaymentContext(stripe, inv.stripeInvoiceId, requestOptions);
        declineCode = context.declineCode ?? context.failureCode;
      }
      await db.update(invoices).set({
        amountDue: typeof obj.amount_due === "number" ? obj.amount_due : inv.amountDue,
        amountRemaining: typeof obj.amount_remaining === "number" ? obj.amount_remaining : inv.amountRemaining,
        remoteStatusCheckedAt: new Date(),
      }).where(eq(invoices.id, inv.id));
      const [openFailure] = await db
        .select({ id: paymentFailures.id })
        .from(paymentFailures)
        .where(and(eq(paymentFailures.invoiceId, inv.id), sql`${paymentFailures.resolvedAt} is null`))
        .orderBy(desc(paymentFailures.occurredAt))
        .limit(1);
      if (openFailure) {
        // Stripe retries the same invoice several times. Keep one unresolved
        // failure row per invoice so failed-attempt retries do not inflate the
        // dashboard, ROI denominator, or failure-count metrics.
        await db
          .update(paymentFailures)
          .set({ declineCode, failureCategory: classifyDecline(declineCode), occurredAt: new Date() })
          .where(eq(paymentFailures.id, openFailure.id));
      } else {
        await db.insert(paymentFailures).values({
          connectionId: inv.connectionId,
          invoiceId: inv.id,
          declineCode,
          failureCategory: classifyDecline(declineCode),
        });
      }
      return { ok: true, handled: "invoice.payment_failed", detail: `category=${classifyDecline(declineCode)}` };
    }
    case "invoice.voided":
    case "invoice.marked_uncollectible": {
      if (!invoiceStripeId) return { ok: true, handled: event.type, detail: "ignored: missing invoice id" };
      const [inv] = await db.select().from(invoices).where(eq(invoices.stripeInvoiceId, invoiceStripeId));
      if (!inv) return { ok: false, detail: "unknown invoice" };
      if (!(await eventMatchesConnection(event, inv.connectionId))) {
        return { ok: true, handled: event.type, detail: "ignored: account mismatch" };
      }
      const status = event.type === "invoice.voided" ? "void" : "uncollectible";
      await db.update(invoices).set({ status }).where(eq(invoices.id, inv.id));
      await settleTerminalInvoice(inv.id, status, null);
      await db
        .update(dunningEvents)
        .set({ status: "skipped", cancelReason: `invoice_${status}`, lockedUntil: null })
        .where(and(
          eq(dunningEvents.invoiceId, inv.id),
          inArray(dunningEvents.status, ["pending", "approved", "awaiting_approval", "paused"]),
        ));
      return { ok: true, handled: event.type };
    }
    case "charge.dispute.created": {
      const invoiceRaw = obj.invoice as string | { id?: string } | undefined;
      let invId = typeof invoiceRaw === "string" ? invoiceRaw : invoiceRaw?.id ?? null;
      if (!invId && event.source !== "mock") {
        const [conn] = await db.select().from(stripeConnections).where(event.boundConnectionId
          ? eq(stripeConnections.id, event.boundConnectionId)
          : eq(stripeConnections.stripeAccountId, event.account)).limit(1);
        if (!conn) return { ok: false, detail: "unknown connection" };
        const { connectionClient } = await import("./live");
        const { disputeInvoiceId } = await import("./payment-context");
        const { stripe, requestOptions } = connectionClient(conn);
        invId = await disputeInvoiceId(stripe, obj, requestOptions);
      }
      if (!invId) return { ok: true, handled: event.type, detail: "ignored: missing invoice ref" };
      const [disputedInv] = await db.select({ id: invoices.id, connectionId: invoices.connectionId }).from(invoices).where(eq(invoices.stripeInvoiceId, invId)).limit(1);
      if (!disputedInv) return { ok: false, detail: "unknown invoice" };
      if (!(await eventMatchesConnection(event, disputedInv.connectionId))) {
        return { ok: true, handled: event.type, detail: "ignored: account mismatch" };
      }
      await db.update(invoices).set({ disputeOpen: true }).where(eq(invoices.id, disputedInv.id));
      await db
        .update(dunningEvents)
        .set({ status: "skipped", cancelReason: "dispute_open", lockedUntil: null })
        .where(and(eq(dunningEvents.invoiceId, disputedInv.id), inArray(dunningEvents.status, ["pending", "approved", "awaiting_approval", "paused"])));
      // Gradual delegation auto-revoke: a dispute means trust is broken — put every
      // rule of this org back under human approval before anything else sends.
      const [disputedConn] = await db.select({ orgId: stripeConnections.orgId }).from(stripeConnections).where(eq(stripeConnections.id, disputedInv.connectionId)).limit(1);
      if (disputedConn) {
        await enqueueWebhookEvent(disputedConn.orgId, "invoice.dispute_opened", {
          invoiceId: invId,
          disputeId: typeof obj.id === "string" ? obj.id : null,
        });
        await db.update(dunningRules).set({
          requireApproval: true,
          version: sql`${dunningRules.version} + 1`,
        }).where(eq(dunningRules.orgId, disputedConn.orgId));
      }
      return { ok: true, handled: "charge.dispute.created", detail: "delegation revoked" };
    }
    case "checkout.session.completed": {
      if (event.source !== "platform" || event.account) {
        return { ok: true, handled: event.type, detail: "ignored: billing event on wrong endpoint" };
      }
      const sessionId = typeof obj.id === "string" ? obj.id : null;
      const customerObject = obj.customer as { id?: string } | string | undefined;
      const subscriptionObject = obj.subscription as { id?: string } | string | undefined;
      const customerId = typeof customerObject === "string" ? customerObject : customerObject?.id ?? null;
      const subscriptionId = typeof subscriptionObject === "string" ? subscriptionObject : subscriptionObject?.id ?? null;
      if (!sessionId || !customerId || !subscriptionId) {
        return { ok: true, handled: event.type, detail: "ignored: incomplete checkout session" };
      }
      const [ledger] = await db
        .select()
        .from(checkoutSessions)
        .where(eq(checkoutSessions.sessionId, sessionId))
        .limit(1);
      if (!ledger) return { ok: false, detail: "unknown checkout session" };
      if (ledger.stripeCustomerId !== customerId) return { ok: false, detail: "checkout customer mismatch" };
      if (obj.mode !== "subscription") return { ok: false, detail: "checkout mode mismatch" };
      const synced = await syncBillingSubscription({
        subscriptionId,
        customerId,
        expectedUserId: ledger.userId,
        expectedOrgId: ledger.orgId,
        expectedPriceId: ledger.priceId,
      });
      if (!synced.ok) return { ok: false, detail: synced.reason };
      await db.update(checkoutSessions).set({ status: "completed" }).where(eq(checkoutSessions.id, ledger.id));
      return { ok: true, handled: event.type, detail: `billing synced for ${synced.userId}` };
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      if (event.source !== "platform" || event.account) {
        return { ok: true, handled: event.type, detail: "ignored: billing event on wrong endpoint" };
      }
      const sub = obj as {
        id?: string; status?: string; current_period_end?: number;
        metadata?: Record<string, unknown>;
        items?: { data?: { price?: { id?: string } }[] };
      };
      if (!sub.id) return { ok: true, handled: event.type, detail: "ignored: missing subscription id" };
      const metaUserId = typeof sub.metadata?.userId === "string" ? sub.metadata.userId : null;
      const customerRaw = (obj as { customer?: string | { id?: string } }).customer;
      const customerId = typeof customerRaw === "string"
        ? customerRaw
        : customerRaw?.id
          ?? (await db.select({ customer: plansBilling.stripeCustomerId }).from(plansBilling).where(eq(plansBilling.stripeSubscriptionId, sub.id)).limit(1))[0]?.customer;
      if (!customerId) return { ok: false, detail: "subscription customer missing" };
      const synced = await syncBillingSubscription({
        subscriptionId: sub.id,
        customerId,
        expectedUserId: metaUserId,
      });
      if (!synced.ok) return { ok: false, detail: synced.reason };
      return { ok: true, handled: event.type, detail: `billing synced for ${synced.userId}` };
    }
    default:
      return { ok: true, handled: event.type, detail: "ignored" };
  }
}

export async function recentEventLog(limit = 8) {
  return db.select().from(stripeEvents).orderBy(desc(stripeEvents.receivedAt)).limit(limit);
}










/**
 * Dormant Stripe-platform billing mapping. Production subscriptions run
 * through Creem; this keeps the legacy platform webhook path coherent while
 * OAuth-based Stripe integration is disabled.
 */
function planFromPriceId(priceId: string | undefined): "starter" | "growth" | null {
  if (!priceId) return null;
  if (priceId === process.env.STRIPE_PRICE_STARTER) return "starter";
  if (priceId === process.env.STRIPE_PRICE_GROWTH) return "growth";
  return null;
}

