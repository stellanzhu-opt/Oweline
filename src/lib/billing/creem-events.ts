import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { lockBillingUser, type DbExecutor } from "@/db/executor";
import {
  billingChangeRequests,
  billingTransactions,
  checkoutSessions,
  plansBilling,
  providerEvents,
  securityEvents,
  users,
} from "@/db/schema";
import { catalogEntryFromProductId } from "./creem";
import { CATALOG } from "./catalog";
import { firstLongTermPayment } from "./refund";
import { TIERS } from "@/lib/plans/gating";
import { enforceTierRuleLimits } from "@/lib/plans/rule-cap";
import { normalizeEmail } from "@/lib/security/identity";
import { isProtectedAdminPlan } from "@/lib/plans/access-policy";
import { enforceTierStripeConnections } from "@/lib/plans/resource-cap";
import { grantSendingBudget } from "@/lib/email/sending-budget";
import { applyDowngradeLocks, clearPlanLocks } from "@/lib/billing/resource-locks";
import { orgs } from "@/db/schema";
import { insertReceivablesEvent } from "@/lib/receivables-telemetry";
import {
  listEntitlementWindows,
  openEntitlementWindow,
  pickActiveSegment,
  truncateEntitlementWindow,
} from "./entitlements";
import {
  getOpenChangeRequest,
  transitionChangeRequest,
} from "./change-requests";
import {
  parseCreemSubscription,
  type CreemSubscriptionSnapshot,
  type CreemTransactionRef,
} from "./creem-contracts";

/**
 * Creem webhook event processor.
 *
 * The provider owns the money. Oweline owns the entitlements. Those two
 * facts are kept apart on purpose:
 *
 * - A provider product change NEVER changes entitlements by itself. It only
 *   completes a change request that the customer confirmed, and only when
 *   there is payment evidence.
 * - An upgrade only grants the higher tier after a matching paid transaction
 *   exists. HTTP 200, a changed product or an "active" status are not proof
 *   that money arrived.
 * - A change we did not initiate is an external change: it is recorded and
 *   reviewed, never silently followed.
 *
 * Events are idempotent by provider event id. A provider retry that reuses
 * the same id is a duplicate; a manual resend with a new id is handled by
 * the business key (transaction id + action).
 */

export interface CreemEventInput {
  id: string;
  eventType: string;
  object: Record<string, unknown>;
}

export interface EventResult {
  ok: boolean;
  duplicate?: boolean;
  handled?: string;
  detail?: string;
}

export type CreemPlanStatus = "trialing" | "active" | "past_due" | "unpaid" | "canceled" | "paused";

/** Fail-closed: unknown provider statuses must not grant or drop entitlements implicitly. */
export function creemStatusToPlanStatus(status: string): CreemPlanStatus | null {
  switch (status) {
    case "active": return "active";
    case "trialing": return "trialing";
    case "past_due": return "past_due";
    case "unpaid": return "unpaid";
    case "paused": return "paused";
    case "canceled": return "canceled";
    // Creem keeps a scheduled cancellation active until the paid period ends.
    // Treating it as active preserves the entitlement; cancelAtPeriodEnd is
    // carried separately so the UI can still surface the pending cancellation.
    case "scheduled_cancel": return "active";
    // A period that ended without payment loses paid entitlements.
    case "expired": return "canceled";
    default: return null;
  }
}

export type BillingIntent =
  | {
      kind: "sync";
      subscriptionId: string;
      customerId: string;
      productId: string;
      status: CreemPlanStatus;
      currentPeriodEnd: Date | null;
      cancelAtPeriodEnd: boolean;
      customerEmail: string | null;
      metadataUserId: string | null;
      /** Product price as reported by Creem, in cents (null when absent). */
      productPrice: number | null;
      eventType: string;
      snapshot: CreemSubscriptionSnapshot;
    }
  | { kind: "checkout_completed"; checkoutId: string }
  | { kind: "refund"; transactionId: string | null; amountCents: number | null; object: Record<string, unknown> }
  | { kind: "dispute"; object: Record<string, unknown> }
  | { kind: "security_log"; eventType: string }
  | { kind: "ignore"; detail: string }
  | { kind: "reject"; detail: string };

export function mapCreemEvent(event: CreemEventInput): BillingIntent {
  switch (event.eventType) {
    case "subscription.active":
    case "subscription.paid":
    case "subscription.update":
    case "subscription.trialing":
    case "subscription.past_due":
    case "subscription.unpaid":
    case "subscription.expired":
    case "subscription.canceled":
    case "subscription.paused":
    case "subscription.scheduled_cancel": {
      const snapshot = parseCreemSubscription(event.object);
      if (!snapshot) return { kind: "reject", detail: "malformed_subscription" };
      const status = creemStatusToPlanStatus(snapshot.status);
      if (!status) return { kind: "reject", detail: `unknown_status:${snapshot.status}` };
      return {
        kind: "sync",
        subscriptionId: snapshot.id,
        customerId: snapshot.customerId,
        productId: snapshot.productId,
        status,
        currentPeriodEnd: snapshot.periodEnd,
        cancelAtPeriodEnd: event.eventType === "subscription.scheduled_cancel" || snapshot.scheduledCancel,
        customerEmail: snapshot.customerEmail,
        metadataUserId: snapshot.metadataUserId,
        productPrice: snapshot.productPriceCents,
        eventType: event.eventType,
        snapshot,
      };
    }
    case "checkout.completed": {
      const checkoutId = typeof event.object?.id === "string" ? event.object.id : "";
      if (!checkoutId) return { kind: "reject", detail: "malformed_checkout" };
      return { kind: "checkout_completed", checkoutId };
    }
    case "refund.created":
    case "refund.created.v2": {
      const tx = event.object as Record<string, unknown>;
      const nested = tx.transaction as Record<string, unknown> | undefined;
      const rawAmount = nested?.refunded_amount ?? tx.refund_amount ?? tx.amount;
      const transactionId =
        typeof nested?.id === "string" ? nested.id :
        typeof tx.transaction_id === "string"
          ? tx.transaction_id
          : typeof tx.id === "string"
            ? tx.id
            : null;
      const amount =
        typeof rawAmount === "number"
          ? rawAmount
          : typeof rawAmount === "string"
            ? Number(rawAmount)
            : null;
      return {
        kind: "refund",
        transactionId,
        amountCents: amount !== null && Number.isSafeInteger(amount) && amount > 0 ? amount : null,
        object: tx,
      };
    }
    case "dispute.created": {
      return { kind: "dispute", object: event.object };
    }
    default:
      return { kind: "ignore", detail: event.eventType };
  }
}

async function resolveBillingRow(intent: Extract<BillingIntent, { kind: "sync" }>, executor: DbExecutor) {
  let [row] = await executor
    .select()
    .from(plansBilling)
    .where(eq(plansBilling.stripeSubscriptionId, intent.subscriptionId))
    .limit(1);
  if (row) return { row, ledger: null as typeof checkoutSessions.$inferSelect | null };

  // Before the first subscription event lands there is no stored subscription
  // id. Identify the buyer from the server-signed checkout metadata first, then
  // from the Creem customer email. Never guess from "the most recent checkout":
  // concurrent buyers share products and that would cross tenant boundaries.
  let userId: string | null = intent.metadataUserId;
  if (!userId && intent.customerEmail) {
    const [user] = await executor
      .select({ id: users.id })
      .from(users)
      .where(eq(users.emailNormalized, normalizeEmail(intent.customerEmail)))
      .limit(1);
    userId = user?.id ?? null;
  }
  if (!userId) return { row: null, ledger: null };

  [row] = await executor.select().from(plansBilling).where(eq(plansBilling.userId, userId)).limit(1);
  if (!row) return { row: null, ledger: null };
  const attemptId = intent.snapshot.checkoutAttemptId;
  if (attemptId && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(attemptId)) {
    return { row: null, ledger: null };
  }

  const [ledger] = await executor
    .select()
    .from(checkoutSessions)
    .where(and(
      eq(checkoutSessions.userId, userId),
      eq(checkoutSessions.priceId, intent.productId),
      inArray(checkoutSessions.status, ["reserved", "open", "completed"]),
      attemptId ? eq(checkoutSessions.id, attemptId) : undefined,
    ))
    .orderBy(desc(checkoutSessions.createdAt))
    .limit(1);
  return { row, ledger: ledger ?? null };
}

async function recordTransaction(input: {
  userId: string;
  subscriptionId: string | null;
  transaction: CreemTransactionRef;
  type?: "payment" | "refund" | "dispute";
}, executor: DbExecutor): Promise<void> {
  await executor
    .insert(billingTransactions)
    .values({
      userId: input.userId,
      provider: "creem",
      transactionId: input.transaction.id,
      subscriptionId: input.subscriptionId,
      orderId: input.transaction.orderId,
      type: input.type ?? "payment",
      status: input.transaction.status ?? "paid",
      amountCents: input.transaction.amountCents ?? 0,
      paidCents: input.transaction.paidCents ?? input.transaction.amountCents ?? 0,
      taxCents: input.transaction.taxCents ?? 0,
      refundedCents: input.transaction.refundedCents ?? 0,
      currency: input.transaction.currency ?? "USD",
      createdAt: input.transaction.createdAt ?? new Date(),
      paidAt: input.transaction.paidAt,
      periodStart: input.transaction.periodStart,
      periodEnd: input.transaction.periodEnd,
    })
    .onConflictDoNothing();
}

/**
 * Mirrors the provider's billing facts into the local row. This never grants
 * or removes an entitlement on its own.
 */
async function mirrorProvider(
  row: typeof plansBilling.$inferSelect,
  intent: Extract<BillingIntent, { kind: "sync" }>,
  patch: Partial<{
    plan: string;
    billingCycle: string | null;
    billingSource: string;
    status: string;
    currentPeriodEnd: Date | null;
    currentPeriodStart: Date | null;
    nextChargeAt: Date | null;
    providerStatus: string;
    cancelAtPeriodEnd: boolean;
    pastDueSince: Date | null;
    trialEndsAt: Date | null;
    paidThrough: Date | null;
    syncState: string;
    lastSuccessfulSyncAt: Date | null;
    catalogVersion: number;
    replaceBinding: boolean;
  }> = {},
  executor: DbExecutor = db,
): Promise<void> {
  const now = new Date();
  await executor
    .update(plansBilling)
    .set({
      plan: intent.snapshot ? patch.plan ?? row.plan : row.plan,
      billingCycle: patch.billingCycle ?? row.billingCycle,
      billingSource: patch.billingSource ?? row.billingSource,
      // Persist the provider identifiers. Without these the "one
      // subscription per account" guard in checkout.ts cannot see an existing
      // paid subscription and a second checkout could be opened.
      stripeSubscriptionId: patch.replaceBinding ? intent.subscriptionId : row.stripeSubscriptionId ?? intent.subscriptionId,
      stripeCustomerId: patch.replaceBinding ? intent.customerId : row.stripeCustomerId ?? intent.customerId,
      stripePriceId: intent.productId,
      status: (patch.status ?? intent.status) as NonNullable<typeof plansBilling.$inferSelect["status"]>,
      currentPeriodEnd: patch.currentPeriodEnd ?? intent.currentPeriodEnd,
      currentPeriodStart: patch.currentPeriodStart ?? intent.snapshot.periodStart,
      nextChargeAt: patch.nextChargeAt ?? intent.snapshot.nextChargeAt,
      providerStatus: patch.providerStatus ?? intent.snapshot.status,
      cancelAtPeriodEnd: patch.cancelAtPeriodEnd ?? intent.cancelAtPeriodEnd,
      pastDueSince:
        patch.pastDueSince !== undefined
          ? patch.pastDueSince
          : intent.status === "past_due"
            ? row.pastDueSince ?? now
            : null,
      trialEndsAt: patch.trialEndsAt !== undefined ? patch.trialEndsAt : null,
      paidThrough: patch.paidThrough ?? intent.snapshot.periodEnd,
      syncState: patch.syncState ?? "synced",
      lastSuccessfulSyncAt: patch.lastSuccessfulSyncAt ?? now,
      catalogVersion: patch.catalogVersion ?? 1,
      rowVersion: sql`${plansBilling.rowVersion} + 1`,
      lastSyncedAt: now,
    })
    .where(eq(plansBilling.id, row.id));
}

/**
 * Applies the tier limits that follow an entitlement change: rules over the
 * per-category cap and Stripe connections over the plan limit are disabled
 * or locked, never deleted.
 */
async function enforceLimits(userId: string, tierId: string, executor: DbExecutor): Promise<void> {
  const tier = TIERS[tierId as "starter" | "growth" | "scale"];
  if (!tier) return;
  const orgId = await orgIdForOwner(userId, executor);
  if (orgId) {
    // Locks follow the plan: an upgrade releases them, a downgrade applies
    // the ones that no longer fit.
    await clearPlanLocks(orgId, executor);
    await applyDowngradeLocks({ orgId, tier }, executor);
  }
  const disabled = await enforceTierRuleLimits(userId, tier, executor);
  const connectionsChanged = await enforceTierStripeConnections(userId, tier.maxStripeConnections, executor);
  if (disabled > 0) {
    await executor.insert(securityEvents).values({
      userId,
      type: "billing.rules_disabled_on_downgrade",
      metadata: { plan: tierId, disabled },
    });
  }
  if (connectionsChanged > 0) {
    await executor.insert(securityEvents).values({
      userId,
      type: "billing.stripe_connections_reconciled",
      metadata: { plan: tierId, changed: connectionsChanged },
    });
  }
}

/** Resolves the organization that owns a billing account. */
async function orgIdForOwner(ownerUserId: string, executor: DbExecutor): Promise<string | null> {
  const [row] = await executor
    .select({ id: orgs.id })
    .from(orgs)
    .where(eq(orgs.ownerUserId, ownerUserId))
    .limit(1);
  return row?.id ?? null;
}

/**
 * Grants the entitlement window that a paid transaction bought.
 *
 * Rules:
 * - The first paid transaction for an account opens the first window.
 * - A renewal opens a new window when the provider now covers a later period.
 * - An upgrade keeps the original period end: the window runs from the
 *   payment moment to the end of the term that was already paid for.
 */
async function grantPaidWindow(input: {
  userId: string;
  tier: string;
  cycle: string;
  periodStart: Date | null;
  periodEnd: Date | null;
  paidAt: Date;
  transactionId: string | null;
}, executor: DbExecutor): Promise<"granted" | "extended" | "unchanged"> {
  const windows = await listEntitlementWindows(input.userId, executor);
  const from = input.periodStart ?? input.paidAt;
  const until = input.periodEnd ?? null;
  const active = pickActiveSegment(windows, input.paidAt);

  if (!active) {
    await openEntitlementWindow({
      userId: input.userId,
      tier: input.tier,
      cycle: input.cycle,
      validFrom: from,
      validUntil: until,
      source: "payment",
      reference: input.transactionId,
    }, executor);
    return "granted";
  }
  if (active.source === "trial" || active.tier !== input.tier) {
    // The paid tier replaces the trial or the older tier.
    await openEntitlementWindow({
      userId: input.userId,
      tier: input.tier,
      cycle: input.cycle,
      validFrom: input.paidAt,
      validUntil: until,
      source: "payment",
      reference: input.transactionId,
    }, executor);
    return "granted";
  }
  if (until && active.validUntil && until.getTime() > active.validUntil.getTime()) {
    // A renewal: the provider now covers a term that starts later.
    await openEntitlementWindow({
      userId: input.userId,
      tier: input.tier,
      cycle: input.cycle,
      validFrom: from,
      validUntil: until,
      source: "payment",
      reference: input.transactionId,
    }, executor);
    return "extended";
  }
  return "unchanged";
}

/**
 * A provider product change that we did not request, or that we requested but
 * have not paid for yet. Neither grants entitlements.
 */
async function handleProductChange(input: {
  row: typeof plansBilling.$inferSelect;
  intent: Extract<BillingIntent, { kind: "sync" }>;
  tier: string;
  cycle: string;
}, executor: DbExecutor): Promise<{ ok: boolean; detail: string }> {
  const { row, intent, tier, cycle } = input;
  const open = await getOpenChangeRequest(row.userId, executor);
  const match = open && open.toProductId === intent.productId ? open : null;

  if (!match) {
    await executor.insert(securityEvents).values({
      userId: row.userId,
      type: "billing.external_provider_change",
      metadata: {
        providerEvent: intent.subscriptionId,
        previousProductId: row.stripePriceId,
        newProductId: intent.productId,
      },
    });
    await mirrorProvider(row, intent, { syncState: "external_change" }, executor);
    return { ok: true, detail: "external_change" };
  }

  if (match.kind === "upgrade") {
    // The provider already points at the new product. The higher tier still
    // waits for a matching paid transaction.
    await mirrorProvider(row, intent, { syncState: "awaiting_payment" }, executor);
    const applied = await tryApplyUpgrade({ row, intent, requestId: match.id, tier, cycle }, executor);
    if (applied) return { ok: true, detail: "upgrade_applied" };
    return { ok: true, detail: "upgrade_awaiting_payment" };
  }

  // Downgrade or cycle change: the provider is prepared for the new product
  // at the end of the period. Entitlements stay exactly where they are until
  // the effective date.
  await mirrorProvider(row, intent, { syncState: "synced" }, executor);
  if (match.status === "scheduled") {
    await transitionChangeRequest(match.id, "provider_prepared", {}, executor);
  }
  return { ok: true, detail: "scheduled_prepared" };
}

/**
 * Applies a confirmed upgrade, but only when a paid transaction exists for
 * this subscription that was created after the request was confirmed.
 */
async function tryApplyUpgrade(input: {
  row: typeof plansBilling.$inferSelect;
  intent: Extract<BillingIntent, { kind: "sync" }>;
  requestId: string;
  tier: string;
  cycle: string;
}, executor: DbExecutor): Promise<boolean> {
  const { row, intent, requestId, tier, cycle } = input;
  const request = await executor
    .select()
    .from(billingChangeRequests)
    .where(eq(billingChangeRequests.id, requestId))
    .limit(1);
  const req = request[0];
  if (!req) return false;
  if (req.status === "applied") return true;

  const tx = intent.snapshot.lastTransaction;
  const paidEvidence =
    intent.eventType === "subscription.paid" ||
    (tx && tx.paidCents !== null && tx.paidCents > 0);
  if (!paidEvidence || !tx) {
    await transitionChangeRequest(requestId, "awaiting_payment", { lastError: "awaiting_payment_evidence" }, executor);
    return false;
  }
  const createdAt = tx.createdAt ?? new Date();
  const confirmedAt = req.confirmedAt ?? req.createdAt;
  if (createdAt.getTime() < confirmedAt.getTime() - 60_000) {
    // The transaction predates the request: this is an old renewal, not the
    // upgrade payment.
    return false;
  }

  await recordTransaction({
    userId: row.userId,
    subscriptionId: intent.subscriptionId,
    transaction: tx,
  }, executor);
  const [payment] = await executor.select().from(billingTransactions)
    .where(and(eq(billingTransactions.provider, "creem"), eq(billingTransactions.transactionId, tx.id))).limit(1);
  if (payment?.userId !== row.userId || payment.subscriptionId !== intent.subscriptionId
    || payment.status === "refunded" || payment.status === "chargeback"
    || (payment.paidCents > 0 && payment.refundedCents >= payment.paidCents)) return false;

  const paidAt = tx.paidAt ?? createdAt;
  const result = await grantPaidWindow({
    userId: row.userId,
    tier,
    cycle,
    // The upgrade keeps the original period end.
    periodStart: paidAt,
    periodEnd: intent.snapshot.periodEnd,
    paidAt,
    transactionId: tx.id,
  }, executor);
  if (result === "unchanged") return false;

  await executor
    .update(plansBilling)
    .set({
      entitlementTier: tier,
      entitlementCycle: cycle,
      entitlementUntil: intent.snapshot.periodEnd,
      paidThrough: intent.snapshot.periodEnd,
      plan: tier,
      billingCycle: cycle,
      syncState: "synced",
    })
    .where(eq(plansBilling.id, row.id));

  await enforceLimits(row.userId, tier, executor);
  const orgId = await orgIdForOwner(row.userId, executor);
  if (orgId) {
    await grantSendingBudget({
      orgId,
      kind: req.fromTier && req.fromTier !== tier ? "upgrade_prorated" : "tier_start",
      tierId: tier as "starter" | "growth" | "scale",
      fromTierId: (req.fromTier as "starter" | "growth" | "scale" | null) ?? null,
      reference: tx.id,
    }, executor);
  }
  await transitionChangeRequest(requestId, "applied", { appliedAt: new Date() }, executor);
  await replayPendingRefunds(tx.id, executor);
  return true;
}

async function applySyncIntent(intent: Extract<BillingIntent, { kind: "sync" }>, executor: DbExecutor): Promise<{ ok: boolean; detail: string }> {
  // The product id alone decides tier and cycle. An unknown product can never
  // grant access, and a price that does not match the catalog is treated as a
  // tampering signal rather than a billing error.
  const entry = catalogEntryFromProductId(intent.productId);
  const { row, ledger } = await resolveBillingRow(intent, executor);
  if (!row) return { ok: false, detail: "unknown_billing_row" };
  await lockBillingUser(executor, row.userId);
  if (!row.stripeSubscriptionId && intent.snapshot.checkoutAttemptId && !ledger) {
    return { ok: false, detail: "unknown_checkout_session" };
  }

  const [owner] = await executor
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, row.userId))
    .limit(1);
  if (isProtectedAdminPlan(owner?.role)) {
    await executor.insert(securityEvents).values({
      userId: row.userId,
      type: "billing.admin_plan_protected",
      metadata: {
        providerEvent: intent.subscriptionId,
        attemptedPlan: entry?.tier ?? null,
      },
    });
    return { ok: true, detail: "admin_plan_protected" };
  }

  if (!entry) {
    if (row.billingSource === "contract") {
      // Contract products (Scale) are granted by a signed contract, never by a
      // self-serve change. Mirror the billing fact and stop there.
      await mirrorProvider(row, intent, {}, executor);
      return { ok: true, detail: "contract_product" };
    }
    return { ok: false, detail: "unknown_product" };
  }

  const expectedPrice = CATALOG[entry.tier][entry.cycle];
  if (intent.productPrice !== null && intent.productPrice !== expectedPrice) {
    return { ok: false, detail: "product_price_mismatch" };
  }
  if (ledger && ledger.userId !== row.userId) return { ok: false, detail: "billing_user_mismatch" };
  let replaceBinding = false;
  if (row.stripeSubscriptionId && row.stripeSubscriptionId !== intent.subscriptionId) {
    // A different subscription id is only allowed when the stored one has
    // actually ended. Anything else would let a second live subscription be
    // attached to the same account.
    const storedEnded =
      row.status === "canceled"
      || row.providerStatus === "canceled"
      || row.providerStatus === "expired"
      || (row.cancelAtPeriodEnd
        && row.currentPeriodEnd
        && row.currentPeriodEnd.getTime() <= Date.now());
    const [previouslyBound] = await executor.select({ id: billingTransactions.id }).from(billingTransactions)
      .where(and(eq(billingTransactions.provider, "creem"), eq(billingTransactions.subscriptionId, intent.subscriptionId)))
      .limit(1);
    if (previouslyBound) return { ok: true, detail: "historical_subscription" };
    if (!storedEnded || ledger?.status !== "completed" || !intent.customerId
      || ledger.id !== intent.snapshot.checkoutAttemptId
      || intent.metadataUserId !== row.userId
      || (row.currentPeriodEnd && ledger.createdAt < row.currentPeriodEnd)
      || (ledger.stripeCustomerId && ledger.stripeCustomerId !== intent.customerId)) {
      return { ok: false, detail: "duplicate_subscription" };
    }
    await executor.update(checkoutSessions).set({ stripeCustomerId: intent.customerId })
      .where(eq(checkoutSessions.id, ledger.id));
    replaceBinding = true;
  } else if (row.stripeCustomerId && row.stripeCustomerId !== intent.customerId) {
    return { ok: false, detail: "stored_customer_mismatch" };
  }

  const productChanged = !!row.stripePriceId && row.stripePriceId !== intent.productId;
  const pending = await getOpenChangeRequest(row.userId, executor);
  if (!replaceBinding && (productChanged || (pending?.kind === "upgrade" && pending.toProductId === intent.productId))) {
    return await handleProductChange({ row, intent, tier: entry.tier, cycle: entry.cycle }, executor);
  }

  await mirrorProvider(row, intent, {
    replaceBinding,
    plan: entry.tier,
    billingCycle: entry.cycle,
    billingSource: "creem",
    status: intent.status,
  }, executor);
  if (intent.status === "canceled") {
    const orgId = await orgIdForOwner(row.userId, executor);
    if (orgId) await insertReceivablesEvent(executor, {
      event: "subscription_cancelled", orgId, dedupeKey: intent.subscriptionId,
    });
  }

  const tx = intent.snapshot.lastTransaction;
  if (tx && (tx.paidCents ?? 0) > 0) {
    if (tx) {
      await recordTransaction({
        userId: row.userId,
        subscriptionId: intent.subscriptionId,
        transaction: tx,
      }, executor);
      const [payment] = await executor.select().from(billingTransactions)
        .where(and(eq(billingTransactions.provider, "creem"), eq(billingTransactions.transactionId, tx.id))).limit(1);
      if (payment?.userId !== row.userId || payment.subscriptionId !== intent.subscriptionId) {
        throw new Error("Billing transaction ownership mismatch");
      }
      if (payment.status === "refunded" || payment.status === "chargeback"
        || (payment.paidCents > 0 && payment.refundedCents >= payment.paidCents)) {
        return { ok: true, detail: "refunded_payment_ignored" };
      }
    }
    const windows = await listEntitlementWindows(row.userId, executor);
    const active = pickActiveSegment(windows, new Date());
    const coversLaterPeriod =
      !!intent.snapshot.periodEnd &&
      (!active || (active.validUntil && intent.snapshot.periodEnd.getTime() > active.validUntil.getTime()));
    if (windows.length === 0 || coversLaterPeriod || (active && active.source === "trial")) {
      const paidAt = tx?.paidAt ?? tx?.createdAt ?? new Date();
      const result = await grantPaidWindow({
        userId: row.userId,
        tier: entry.tier,
        cycle: entry.cycle,
        periodStart: intent.snapshot.periodStart,
        periodEnd: intent.snapshot.periodEnd,
        paidAt,
        transactionId: tx?.id ?? null,
      }, executor);
      if (result !== "unchanged") {
        await executor
          .update(plansBilling)
          .set({
            entitlementTier: entry.tier,
            entitlementCycle: entry.cycle,
            entitlementUntil: intent.snapshot.periodEnd,
            paidThrough: intent.snapshot.periodEnd,
          })
          .where(eq(plansBilling.id, row.id));
        await enforceLimits(row.userId, entry.tier, executor);
        const changedOrgId = await orgIdForOwner(row.userId, executor);
        if (changedOrgId) {
          await insertReceivablesEvent(executor, {
            event: "subscription_started", orgId: changedOrgId, dedupeKey: intent.subscriptionId,
          }, paidAt);
          // A trial that converts keeps the room it already had this month.
          // Every other tier change starts the new window from the tier limit.
          const previous = pickActiveSegment(windows, paidAt);
          await grantSendingBudget({
            orgId: changedOrgId,
            kind: previous?.source === "trial" ? "trial" : "tier_start",
            tierId: entry.tier as "starter" | "growth" | "scale",
            reference: tx?.id ?? null,
          }, executor);
        }
      }
    }
    if (replaceBinding && pending && row.pendingRequestId === pending.id
      && pending.toProductId === intent.productId && pending.effectiveAt && pending.effectiveAt <= new Date()
      && (pending.kind === "downgrade" || pending.kind === "cycle_change")) {
      const applied = await transitionChangeRequest(pending.id, "applied", { appliedAt: new Date() }, executor);
      if (applied.ok) {
        await executor.update(plansBilling).set({
          pendingTier: null, pendingCycle: null, pendingKind: null, pendingEffectiveAt: null, pendingRequestId: null,
        }).where(and(eq(plansBilling.id, row.id), eq(plansBilling.pendingRequestId, pending.id)));
      }
    }
  }
  if (tx) await replayPendingRefunds(tx.id, executor);

  return { ok: true, detail: `synced ${row.userId}` };
}

/**
 * A refund terminates the entitlement the refund paid for. A partial refund
 * keeps it: the customer still paid for part of the term.
 */
async function applyRefundIntent(
  intent: Extract<BillingIntent, { kind: "refund" }>,
  executor: DbExecutor,
): Promise<{ ok: boolean; detail: string }> {
  if (!intent.transactionId) return { ok: true, detail: "refund_without_transaction" };
  const [tx] = await executor
    .select()
    .from(billingTransactions)
    .where(and(eq(billingTransactions.provider, "creem"), eq(billingTransactions.transactionId, intent.transactionId)))
    .limit(1);
  if (!tx) {
    // The payment has not been mirrored yet. Record the refund so the next
    // transaction sync can reconcile it.
    await executor.insert(securityEvents).values({
      type: "billing.refund_unmatched",
      metadata: { transactionId: intent.transactionId, amountCents: intent.amountCents },
    });
    return { ok: true, detail: "refund_unmatched" };
  }
  await lockBillingUser(executor, tx.userId);
  const refunded = Math.max(intent.amountCents ?? 0, tx.refundedCents ?? 0);
  const paid = tx.paidCents ?? 0;
  const full = paid > 0 && refunded >= paid;
  await executor
    .update(billingTransactions)
    .set({ refundedCents: refunded, status: full ? "refunded" : "partially_refunded", type: "refund" })
    .where(eq(billingTransactions.id, tx.id));
  if (!full) {
    await executor.insert(securityEvents).values({
      userId: tx.userId,
      type: "billing.refund_partial",
      metadata: { transactionId: intent.transactionId, refunded, paid },
    });
    return { ok: true, detail: "refund_partial" };
  }
  const firstTerm = await firstLongTermPayment(tx.userId, executor);
  if (firstTerm?.transactionId === tx.transactionId) {
    await executor.update(plansBilling).set({ firstTermRefundUsedAt: new Date() }).where(and(
      eq(plansBilling.userId, tx.userId), isNull(plansBilling.firstTermRefundUsedAt),
    ));
  }
  const request = await getOpenChangeRequest(tx.userId, executor);
  if (request?.kind === "refund" && request.subscriptionId === tx.subscriptionId) {
    await transitionChangeRequest(request.id, "applied", { appliedAt: new Date() }, executor);
  }
  // Full refund: the paid window ends at the refund moment.
  const windows = await listEntitlementWindows(tx.userId, executor);
  const active = pickActiveSegment(windows, new Date());
  if (windows.some((window) => window.reference === tx.transactionId)) {
    // The window that this payment bought is truncated at the refund
    // moment: the customer keeps what they paid for up to now and nothing
    // after it. Opening a replacement window would leave the refunded
    // window in force.
    await truncateEntitlementWindow(tx.userId, new Date(), {
      reference: tx.transactionId,
    }, executor);
    if (active?.reference === tx.transactionId) await executor
      .update(plansBilling)
      .set({ syncState: "refunded" })
      .where(eq(plansBilling.userId, tx.userId));
  }
  return { ok: true, detail: "refund_applied" };
}

/**
 * A dispute is a security event, not a billing state: the organization's
 * sending is suspended immediately and stays suspended until a human clears
 * it. Retries must not restart the clock.
 */
async function applyDisputeIntent(
  intent: Extract<BillingIntent, { kind: "dispute" }>,
  executor: DbExecutor,
): Promise<{ ok: boolean; detail: string }> {
  const subscriptionId =
    typeof (intent.object.subscription as { id?: unknown } | undefined)?.id === "string"
      ? String((intent.object.subscription as { id: string }).id)
      : typeof (intent.object as Record<string, unknown>).subscription_id === "string"
      ? String((intent.object as Record<string, unknown>).subscription_id)
      : null;
  await executor.insert(securityEvents).values({
    type: "billing.dispute_opened",
    metadata: { subscriptionId },
  });
  if (subscriptionId) {
    const [row] = await executor
      .select({ userId: plansBilling.userId })
      .from(plansBilling)
      .where(eq(plansBilling.stripeSubscriptionId, subscriptionId))
      .limit(1);
    if (row) {
      await executor
        .update(plansBilling)
        .set({ billingHold: true, syncState: "conflict" })
        .where(eq(plansBilling.userId, row.userId));
    }
  }
  return { ok: true, detail: "dispute_applied" };
}

async function replayPendingRefunds(transactionId: string, executor: DbExecutor): Promise<void> {
  const pending = await executor.select().from(providerEvents).where(and(
    eq(providerEvents.provider, "creem"),
    eq(providerEvents.status, "awaiting_transaction"),
    isNull(providerEvents.processedAt),
    sql`${providerEvents.normalizedPayload}->>'transactionId' = ${transactionId}`,
  )).orderBy(providerEvents.createdAt);
  for (const event of pending) {
    const amount = event.normalizedPayload?.amountCents;
    const result = await applyRefundIntent({
      kind: "refund", transactionId, amountCents: typeof amount === "number" ? amount : null, object: {},
    }, executor);
    if (result.ok && result.detail !== "refund_unmatched") {
      await executor.update(providerEvents).set({ status: "processed", processedAt: new Date() })
        .where(eq(providerEvents.id, event.id));
    }
  }
}

async function applyCheckoutCompleted(
  intent: Extract<BillingIntent, { kind: "checkout_completed" }>,
  executor: DbExecutor,
): Promise<{ ok: boolean; detail: string }> {
  const [ledger] = await executor
    .select()
    .from(checkoutSessions)
    .where(eq(checkoutSessions.sessionId, intent.checkoutId))
    .limit(1);
  if (!ledger) return { ok: false, detail: "unknown_checkout_session" };
  await executor.update(checkoutSessions)
    .set({ status: "completed" })
    .where(eq(checkoutSessions.id, ledger.id));
  return { ok: true, detail: "ledger_completed" };
}

/**
 * Applies a subscription object fetched directly from Creem (after an upgrade).
 * Reuses the exact same validation path as the webhook: unknown products and
 * price mismatches still fail closed.
 */
export async function syncCreemSubscriptionSnapshot(
  object: Record<string, unknown>,
): Promise<{ ok: boolean; detail: string }> {
  const intent = mapCreemEvent({ id: "snapshot", eventType: "subscription.update", object });
  if (intent.kind !== "sync") return { ok: false, detail: "malformed_subscription" };
  return db.transaction(async (tx) => {
    await lockCreemProjection(tx);
    return applySyncIntent(intent, tx);
  });
}

/**
 * Serialises deliveries of the same provider event inside this process.
 *
 * Creem retries with the same event id and a manual resend uses a new id.
 * Holding a per-id lock closes the read-then-insert race before the durable
 * provider_events marker is written, while the business keys below (transaction
 * id, entitlement reference) close the cross-id duplicate path.
 */
const creemEventLocks = new Map<string, Promise<void>>();

async function lockCreemProjection(executor: DbExecutor): Promise<void> {
  await executor.execute(sql`select pg_advisory_xact_lock(hashtext('oweline:creem:projection'))`);
}

async function withCreemEventLock<T>(eventId: string, task: () => Promise<T>): Promise<T> {
  while (creemEventLocks.has(eventId)) await creemEventLocks.get(eventId);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  creemEventLocks.set(eventId, gate);
  try {
    return await task();
  } finally {
    creemEventLocks.delete(eventId);
    release();
  }
}

export async function handleCreemEvent(event: CreemEventInput): Promise<EventResult> {
  return withCreemEventLock(event.id, () => db.transaction((tx) => handleCreemEventUnlocked(event, tx)));
}

/**
 * Reclaim window for a crashed Creem delivery.
 *
 * A marker row without processedAt means the process died between the insert
 * and the business transaction. Creem retries the event, but a marker that is
 * never reclaimed blocks the event forever, so stale markers are deleted and
 * the delivery is processed again.
 */
const CREEM_EVENT_STALE_MS = 10 * 60_000;

function creemEventStaleMs(env: Record<string, string | undefined> = process.env): number {
  const raw = env.CREEM_EVENT_STALE_MS?.trim();
  if (!raw) return CREEM_EVENT_STALE_MS;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 60_000 ? parsed : CREEM_EVENT_STALE_MS;
}

function isStaleCreemMarker(
  row: { processedAt: Date | null; createdAt: Date | null } | undefined,
): boolean {
  if (!row || row.processedAt || !row.createdAt) return false;
  return Date.now() - new Date(row.createdAt).getTime() > creemEventStaleMs();
}

async function handleCreemEventUnlocked(event: CreemEventInput, executor: DbExecutor): Promise<EventResult> {
  await lockCreemProjection(executor);
  const [duplicate] = await executor
    .select({ processedAt: providerEvents.processedAt, createdAt: providerEvents.createdAt, status: providerEvents.status })
    .from(providerEvents)
    .where(and(eq(providerEvents.provider, "creem"), eq(providerEvents.providerEventId, event.id)))
    .limit(1);
  if (duplicate) {
    if (duplicate.processedAt) return { ok: true, duplicate: true, handled: "duplicate" };
    if (duplicate.status === "awaiting_transaction") return { ok: true, duplicate: true, handled: "duplicate" };
    if (!isStaleCreemMarker(duplicate)) {
      // A crashed attempt that is still inside the reclaim window; Creem retries later.
      return { ok: false, handled: "processing" };
    }
    // Reclaim the dead marker, otherwise the event stays blocked forever.
    await executor.delete(providerEvents).where(and(
      eq(providerEvents.provider, "creem"),
      eq(providerEvents.providerEventId, event.id),
      isNull(providerEvents.processedAt),
    ));
  }

  let markerId: string | null = null;
  for (let attempt = 0; attempt < 2 && !markerId; attempt++) {
    const inserted = await executor
      .insert(providerEvents)
      .values({ provider: "creem", providerEventId: event.id, type: event.eventType })
      .onConflictDoNothing()
      .returning({ id: providerEvents.id });
    if (inserted.length > 0) {
      markerId = inserted[0].id;
      break;
    }
    // The durable Creem index rejected the insert: another delivery holds the marker.
    const [existing] = await executor
      .select({ processedAt: providerEvents.processedAt, createdAt: providerEvents.createdAt })
      .from(providerEvents)
      .where(and(eq(providerEvents.provider, "creem"), eq(providerEvents.providerEventId, event.id)))
      .limit(1);
    if (existing?.processedAt) return { ok: true, duplicate: true, handled: "duplicate" };
    if (!isStaleCreemMarker(existing)) return { ok: false, handled: "processing" };
    await executor.delete(providerEvents).where(and(
      eq(providerEvents.provider, "creem"),
      eq(providerEvents.providerEventId, event.id),
      isNull(providerEvents.processedAt),
    ));
  }
  if (!markerId) return { ok: false, handled: "processing" };

  try {
    const intent = mapCreemEvent(event);
    let ok = true;
    let detail: string = intent.kind;
    if (intent.kind === "sync") {
      const applied = await applySyncIntent(intent, executor);
      ok = applied.ok;
      detail = applied.detail;
    } else if (intent.kind === "checkout_completed") {
      const applied = await applyCheckoutCompleted(intent, executor);
      ok = applied.ok;
      detail = applied.detail;
    } else if (intent.kind === "refund") {
      const applied = await applyRefundIntent(intent, executor);
      ok = applied.ok;
      detail = applied.detail;
    } else if (intent.kind === "dispute") {
      const applied = await applyDisputeIntent(intent, executor);
      ok = applied.ok;
      detail = applied.detail;
    } else if (intent.kind === "security_log") {
      await executor.insert(securityEvents).values({
        type: `creem.${intent.eventType}`,
        metadata: { providerEventId: event.id },
      });
      detail = intent.eventType;
    } else if (intent.kind === "reject") {
      ok = false;
      detail = intent.detail;
    }
    // A signed event we could not honour is a security-relevant signal: it can
    // mean a misconfigured product or an attempt to promote an unknown product.
    const suspicious = intent.kind === "reject"
      || detail === "unknown_product"
      || detail === "product_price_mismatch"
      || detail === "duplicate_subscription"
      || detail === "stored_customer_mismatch";
    if (!ok && suspicious) {
      await executor.insert(securityEvents).values({
        type: "billing.creem_sync_rejected",
        metadata: {
          providerEventId: event.id,
          eventType: event.eventType,
          detail,
          productId: intent.kind === "sync" ? intent.productId : null,
        },
      });
    }
    if (ok && intent.kind === "refund" && detail === "refund_unmatched") {
      await executor.update(providerEvents).set({
        status: "awaiting_transaction",
        payloadVersion: 1,
        normalizedPayload: { transactionId: intent.transactionId, amountCents: intent.amountCents },
      }).where(eq(providerEvents.id, markerId));
    } else if (ok) {
      await executor.update(providerEvents)
        .set({ status: "processed", processedAt: new Date() })
        .where(and(eq(providerEvents.provider, "creem"), eq(providerEvents.providerEventId, event.id)));
    } else {
      // Release this marker so Creem's retry can heal a transient failure.
      // Only this delivery's marker row is removed.
      await executor.delete(providerEvents).where(eq(providerEvents.id, markerId));
    }
    return { ok, handled: intent.kind, detail };
  } catch (error) {
    // Release this marker so Creem's retry can heal a transient failure.
    await executor.delete(providerEvents).where(eq(providerEvents.id, markerId));
    throw error;
  }
}

/**
 * Re-reads a provider subscription and replays it through the normal path.
 * Used to heal a missed webhook without ever guessing an entitlement.
 */
export async function reconcileCreemSubscription(
  subscriptionId: string,
  snapshot: Record<string, unknown>,
): Promise<{ ok: boolean; detail: string }> {
  return syncCreemSubscriptionSnapshot(snapshot);
}


