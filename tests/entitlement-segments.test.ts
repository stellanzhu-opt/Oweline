import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  CREEM_PRODUCTS,
  TEST_ORG_ID,
  TEST_USER_ID,
  createBillingTestDb,
  withCreemProducts,
  type BillingTestDb,
} from "./helpers/billing-db";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { createChangeRequest } from "@/lib/billing/change-requests";
import { handleCreemEvent, mapCreemEvent } from "@/lib/billing/creem-events";
import {
  listEntitlementWindows,
  openEntitlementWindow,
  resolveEntitlementTier,
} from "@/lib/billing/entitlements";
import { resolveEffectiveTier } from "@/lib/plans/plan";

/**
 * Entitlement windows are the only thing that grants a paid tier.
 *
 * These tests run the real webhook path against a real database, because the
 * rules under test ("no tier without money", "a product change is not an
 * entitlement", "a refund takes the entitlement back") are only enforced by
 * the combination of the event handler and the database rows.
 */

const DAY_MS = 86_400_000;
const NOW = new Date();
/** A term that is running right now: started a month ago, ends in two months. */
const PERIOD_START = new Date(NOW.getTime() - 30 * DAY_MS);
const PERIOD_END = new Date(NOW.getTime() + 60 * DAY_MS);

let testDb: BillingTestDb;

function subscriptionPayload(options: {
  productId: string;
  priceCents: number;
  status?: string;
  lastTransaction?: Record<string, unknown>;
}): Record<string, unknown> {
  return {
    id: "sub_1",
    status: options.status ?? "active",
    product: { id: options.productId, price: options.priceCents },
    customer: { id: "cus_1", email: "owner@example.com" },
    metadata: { userId: TEST_USER_ID },
    current_period_start_date: PERIOD_START.toISOString(),
    current_period_end_date: PERIOD_END.toISOString(),
    ...(options.lastTransaction ? { last_transaction: options.lastTransaction } : {}),
  };
}

async function resetDb(): Promise<void> {
  await db.delete(schema.emailSendingGrants);
  await db.delete(schema.emailSendingBudgets);
  await db.delete(schema.entitlementSegments);
  await db.delete(schema.billingChangeRequests);
  await db.delete(schema.billingTransactions);
  await db.delete(schema.securityEvents);
  await db.delete(schema.providerEvents);
  await db.delete(schema.plansBilling);
  await db.delete(schema.orgs);
  await db.delete(schema.users);
}

async function seedAccount(options: { role?: string } = {}): Promise<void> {
  await db.insert(schema.users).values({
    id: TEST_USER_ID,
    email: "owner@example.com",
    emailNormalized: "owner@example.com",
    name: "Owner",
    role: options.role ?? "user",
    emailVerifiedAt: new Date(),
  });
  await db.insert(schema.orgs).values({
    id: TEST_ORG_ID,
    ownerUserId: TEST_USER_ID,
    name: "Acme",
    brandName: "Acme",
    replyToEmail: "billing@example.com",
    replyToVerifiedAt: new Date(),
  });
  await db.insert(schema.plansBilling).values({
    userId: TEST_USER_ID,
    plan: "starter",
    billingCycle: "quarter",
    stripeSubscriptionId: "sub_1",
    stripeCustomerId: "cus_1",
    stripePriceId: CREEM_PRODUCTS["starter:quarter"],
    status: "active",
    currentPeriodStart: PERIOD_START,
    currentPeriodEnd: PERIOD_END,
    rowVersion: 1,
  });
}

/** A paid Starter window covering the current term. */
async function openPaidStarterWindow(reference = "txn_old"): Promise<void> {
  await openEntitlementWindow({
    userId: TEST_USER_ID,
    tier: "starter",
    cycle: "quarter",
    validFrom: PERIOD_START,
    validUntil: PERIOD_END,
    source: "payment",
    reference,
  });
}

beforeAll(async () => {
  withCreemProducts();
  testDb = await createBillingTestDb();
}, 60_000);

afterAll(async () => {
  await testDb?.cleanup();
});

beforeEach(async () => {
  await resetDb();
});

describe("trial to paid", () => {
  it("ends the trial the moment the payment lands", async () => {
    await seedAccount();
    const trialFrom = new Date(NOW.getTime() - 5 * DAY_MS);
    const paidAt = new Date(NOW.getTime() - 2 * DAY_MS);
    await openEntitlementWindow({
      userId: TEST_USER_ID,
      tier: "trial",
      cycle: null,
      validFrom: trialFrom,
      validUntil: null,
      source: "trial",
      reference: "trial_1",
    });
    expect((await resolveEntitlementTier(TEST_USER_ID, paidAt)).tier.id).toBe("trial");

    await openEntitlementWindow({
      userId: TEST_USER_ID,
      tier: "growth",
      cycle: "month",
      validFrom: paidAt,
      validUntil: new Date(NOW.getTime() + 28 * DAY_MS),
      source: "payment",
      reference: "txn_paid_1",
    });

    const windows = await listEntitlementWindows(TEST_USER_ID);
    const trial = windows.find((w) => w.source === "trial");
    expect(trial?.validUntil?.toISOString()).toBe(paidAt.toISOString());
    // Only one window is active after the conversion.
    const active = windows.filter(
      (w) =>
        w.validFrom.getTime() <= paidAt.getTime() &&
        (!w.validUntil || w.validUntil.getTime() > paidAt.getTime()),
    );
    expect(active).toHaveLength(1);
    expect(active[0].tier).toBe("growth");
    expect((await resolveEntitlementTier(TEST_USER_ID, paidAt)).tier.id).toBe("growth");
  });
});

describe("an upgrade needs money", () => {
  it("does not grant the higher tier when the product changed but nothing was paid", async () => {
    await seedAccount();
    await openPaidStarterWindow();
    await createChangeRequest({
      userId: TEST_USER_ID,
      kind: "upgrade",
      fromTier: "starter",
      fromCycle: "quarter",
      toTier: "growth",
      toCycle: "quarter",
      fromProductId: CREEM_PRODUCTS["starter:quarter"],
      toProductId: CREEM_PRODUCTS["growth:quarter"],
      status: "confirmed",
      effectiveAt: null,
      snapshotVersion: 1,
      subscriptionId: "sub_1",
    });

    const result = await handleCreemEvent({
      id: "evt_upgrade_unpaid",
      eventType: "subscription.update",
      object: subscriptionPayload({
        productId: CREEM_PRODUCTS["growth:quarter"],
        priceCents: 32100,
      }),
    });

    expect(result.ok).toBe(true);
    expect(result.detail).toBe("upgrade_awaiting_payment");
    const windows = await listEntitlementWindows(TEST_USER_ID);
    expect(windows.some((w) => w.tier === "growth")).toBe(false);
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe("starter");
  });

  it("does not grant the higher tier when subscription.paid carries no transaction", async () => {
    await seedAccount();
    await openPaidStarterWindow();
    await createChangeRequest({
      userId: TEST_USER_ID,
      kind: "upgrade",
      fromTier: "starter",
      fromCycle: "quarter",
      toTier: "growth",
      toCycle: "quarter",
      fromProductId: CREEM_PRODUCTS["starter:quarter"],
      toProductId: CREEM_PRODUCTS["growth:quarter"],
      status: "confirmed",
      effectiveAt: null,
      snapshotVersion: 1,
      subscriptionId: "sub_1",
    });

    const result = await handleCreemEvent({
      id: "evt_upgrade_paid_without_tx",
      eventType: "subscription.paid",
      object: subscriptionPayload({
        productId: CREEM_PRODUCTS["growth:quarter"],
        priceCents: 32100,
      }),
    });

    expect(result.detail).toBe("upgrade_awaiting_payment");
    const windows = await listEntitlementWindows(TEST_USER_ID);
    expect(windows.some((w) => w.tier === "growth")).toBe(false);
  });

  it("grants the higher tier once a paid transaction arrives, keeping the original period end", async () => {
    await seedAccount();
    await openPaidStarterWindow();
    const request = await createChangeRequest({
      userId: TEST_USER_ID,
      kind: "upgrade",
      fromTier: "starter",
      fromCycle: "quarter",
      toTier: "growth",
      toCycle: "quarter",
      fromProductId: CREEM_PRODUCTS["starter:quarter"],
      toProductId: CREEM_PRODUCTS["growth:quarter"],
      status: "confirmed",
      effectiveAt: null,
      snapshotVersion: 1,
      subscriptionId: "sub_1",
    });

    const paidAt = new Date(NOW.getTime() + 1000);
    const result = await handleCreemEvent({
      id: "evt_upgrade_paid",
      eventType: "subscription.paid",
      object: subscriptionPayload({
        productId: CREEM_PRODUCTS["growth:quarter"],
        priceCents: 32100,
        lastTransaction: {
          id: "txn_upgrade_1",
          amount: 32100,
          paid_amount: 32100,
          status: "paid",
          type: "payment",
          currency: "USD",
          created_at: paidAt.toISOString(),
          paid_at: paidAt.toISOString(),
        },
      }),
    });

    expect(result.detail).toBe("upgrade_applied");
    const windows = await listEntitlementWindows(TEST_USER_ID);
    const growth = windows.find((w) => w.tier === "growth");
    expect(growth).toBeDefined();
    // The term that was already paid for is not extended: the upgrade buys the
    // remaining days of the same period.
    expect(growth?.validUntil?.toISOString()).toBe(PERIOD_END.toISOString());
    const updated = await db
      .select()
      .from(schema.billingChangeRequests)
      .where(eq(schema.billingChangeRequests.id, request.id));
    expect(updated[0].status).toBe("applied");
  });
});

describe("provider events that must not move entitlements", () => {
  it("records an external product change without granting anything", async () => {
    await seedAccount();
    await openPaidStarterWindow();

    const result = await handleCreemEvent({
      id: "evt_external_change",
      eventType: "subscription.update",
      object: subscriptionPayload({
        productId: CREEM_PRODUCTS["growth:year"],
        priceCents: 114000,
      }),
    });

    expect(result.detail).toBe("external_change");
    const windows = await listEntitlementWindows(TEST_USER_ID);
    expect(windows.some((w) => w.tier === "growth")).toBe(false);
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe("starter");
    const events = await db.select().from(schema.securityEvents);
    expect(events.some((e) => e.type === "billing.external_provider_change")).toBe(true);
  });

  it("keeps the paid tier when the subscription is only scheduled to cancel", async () => {
    await seedAccount();
    await openPaidStarterWindow();

    const result = await handleCreemEvent({
      id: "evt_scheduled_cancel",
      eventType: "subscription.scheduled_cancel",
      object: subscriptionPayload({
        productId: CREEM_PRODUCTS["starter:quarter"],
        priceCents: 13200,
      }),
    });

    expect(result.ok).toBe(true);
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe("starter");
    const [row] = await db
      .select()
      .from(schema.plansBilling)
      .where(eq(schema.plansBilling.userId, TEST_USER_ID));
    expect(row.cancelAtPeriodEnd).toBe(true);
  });

  it("never rewrites an existing window when the provider product changes", async () => {
    await seedAccount();
    await openPaidStarterWindow();
    const before = await listEntitlementWindows(TEST_USER_ID);

    await handleCreemEvent({
      id: "evt_external_change_2",
      eventType: "subscription.update",
      object: subscriptionPayload({
        productId: CREEM_PRODUCTS["growth:year"],
        priceCents: 114000,
      }),
    });

    const after = await listEntitlementWindows(TEST_USER_ID);
    expect(after).toHaveLength(before.length);
    expect(after[0].tier).toBe("starter");
    expect(after[0].reference).toBe("txn_old");
    expect(after[0].validFrom.toISOString()).toBe(before[0].validFrom.toISOString());
    expect(after[0].validUntil?.toISOString()).toBe(before[0].validUntil?.toISOString());
  });

  it("persists provider ids and rejects a second subscription", async () => {
    await seedAccount();
    await db
      .update(schema.plansBilling)
      .set({ stripeSubscriptionId: null, stripeCustomerId: null, stripePriceId: null })
      .where(eq(schema.plansBilling.userId, TEST_USER_ID));

    const first = await handleCreemEvent({
      id: "evt_persist_provider_ids",
      eventType: "subscription.paid",
      object: subscriptionPayload({
        productId: CREEM_PRODUCTS["starter:quarter"],
        priceCents: 13200,
      }),
    });
    expect(first.ok).toBe(true);

    const [row] = await db
      .select()
      .from(schema.plansBilling)
      .where(eq(schema.plansBilling.userId, TEST_USER_ID));
    expect(row.stripeSubscriptionId).toBe("sub_1");
    expect(row.stripeCustomerId).toBe("cus_1");
    expect(row.stripePriceId).toBe(CREEM_PRODUCTS["starter:quarter"]);
    expect(row.billingSource).toBe("creem");

    const second = await handleCreemEvent({
      id: "evt_second_subscription",
      eventType: "subscription.paid",
      object: {
        ...subscriptionPayload({
          productId: CREEM_PRODUCTS["growth:month"],
          priceCents: 11900,
        }),
        id: "sub_2",
      },
    });
    expect(second.ok).toBe(false);
    expect(second.detail).toBe("duplicate_subscription");
  });
});

describe("refund and dispute", () => {
  it("takes the entitlement back when the payment is refunded in full", async () => {
    await seedAccount();
    await db.insert(schema.billingTransactions).values({
      userId: TEST_USER_ID,
      provider: "creem",
      transactionId: "txn_refund_1",
      subscriptionId: "sub_1",
      type: "payment",
      status: "paid",
      amountCents: 13200,
      paidCents: 13200,
      periodStart: PERIOD_START,
      periodEnd: PERIOD_END,
      paidAt: PERIOD_START,
    });
    await openPaidStarterWindow("txn_refund_1");
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe("starter");

    const result = await handleCreemEvent({
      id: "evt_refund_full",
      eventType: "refund.created",
      object: { transaction_id: "txn_refund_1", amount: 13200 },
    });

    expect(result.ok).toBe(true);
    expect(result.detail).toBe("refund_applied");
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe("read_only");
    const [tx] = await db
      .select()
      .from(schema.billingTransactions)
      .where(eq(schema.billingTransactions.transactionId, "txn_refund_1"));
    expect(tx.status).toBe("refunded");
  });

  it("keeps the entitlement when the refund is only partial", async () => {
    await seedAccount();
    await db.insert(schema.billingTransactions).values({
      userId: TEST_USER_ID,
      provider: "creem",
      transactionId: "txn_refund_2",
      subscriptionId: "sub_1",
      type: "payment",
      status: "paid",
      amountCents: 13200,
      paidCents: 13200,
      periodStart: PERIOD_START,
      periodEnd: PERIOD_END,
      paidAt: PERIOD_START,
    });
    await openPaidStarterWindow("txn_refund_2");

    const result = await handleCreemEvent({
      id: "evt_refund_partial",
      eventType: "refund.created",
      object: { transaction_id: "txn_refund_2", amount: 1000 },
    });

    expect(result.detail).toBe("refund_partial");
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe("starter");
    const events = await db.select().from(schema.securityEvents);
    expect(events.some((e) => e.type === "billing.refund_partial")).toBe(true);
  });

  it("holds billing on a dispute so the workspace stops sending", async () => {
    await seedAccount();
    await openPaidStarterWindow();

    const result = await handleCreemEvent({
      id: "evt_dispute",
      eventType: "dispute.created",
      object: { subscription_id: "sub_1" },
    });

    expect(result.ok).toBe(true);
    const [row] = await db
      .select()
      .from(schema.plansBilling)
      .where(eq(schema.plansBilling.userId, TEST_USER_ID));
    expect(row.billingHold).toBe(true);
    // A held workspace loses paid access and stops sending. It does not
    // silently keep delivering on a disputed payment.
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe("read_only");
  });
});

describe("event mapping", () => {
  it("rejects a malformed subscription instead of guessing", () => {
    const intent = mapCreemEvent({
      id: "evt_bad",
      eventType: "subscription.update",
      object: { status: "active" },
    });
    expect(intent.kind).toBe("reject");
  });

  it("maps a scheduled cancel as a sync with the cancel flag set", () => {
    const intent = mapCreemEvent({
      id: "evt_cancel",
      eventType: "subscription.scheduled_cancel",
      object: subscriptionPayload({
        productId: CREEM_PRODUCTS["starter:quarter"],
        priceCents: 13200,
      }),
    });
    expect(intent.kind).toBe("sync");
    if (intent.kind !== "sync") return;
    expect(intent.cancelAtPeriodEnd).toBe(true);
    expect(intent.status).toBe("active");
  });
});
