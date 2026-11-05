import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import fs from "node:fs";
import path from "node:path";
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
import {
  cancelOpenRequests,
  canTransition,
  createChangeRequest,
  findChangeRequestByIdempotencyKey,
  findScheduledRequest,
  getOpenChangeRequest,
  transitionChangeRequest,
} from "@/lib/billing/change-requests";
import { handleCreemEvent } from "@/lib/billing/creem-events";
import { catalogEntryFromProductId } from "@/lib/billing/creem";
import { allTransitions } from "@/lib/billing/lifecycle";
import { openEntitlementWindow } from "@/lib/billing/entitlements";
import { isProtectedAdminPlan } from "@/lib/plans/access-policy";

/**
 * The change-request state machine is the only thing that may change an
 * entitlement. These tests check the guarantees a customer relies on: one
 * open request per account, a submit that is never charged twice, a second
 * browser that is asked to reconfirm, and a timed-out provider call that is
 * never blindly retried.
 */

const ACTIONS_PATH = path.join(process.cwd(), "src/app/actions.ts");
const DAY_MS = 86_400_000;
const NOW = new Date();
const PERIOD_START = new Date(NOW.getTime() - 30 * DAY_MS);
const PERIOD_END = new Date(NOW.getTime() + 60 * DAY_MS);

let testDb: BillingTestDb;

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

async function seedAccount(options: {
  role?: string;
  billingSource?: string;
  stripePriceId?: string;
} = {}): Promise<void> {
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
    stripePriceId: options.stripePriceId ?? CREEM_PRODUCTS["starter:quarter"],
    status: "active",
    billingSource: options.billingSource ?? "creem",
    currentPeriodStart: PERIOD_START,
    currentPeriodEnd: PERIOD_END,
    rowVersion: 1,
  });
  await openEntitlementWindow({
    userId: TEST_USER_ID,
    tier: "starter",
    cycle: "quarter",
    validFrom: PERIOD_START,
    validUntil: PERIOD_END,
    source: "payment",
    reference: "txn_old",
  });
}

function baseRequest(overrides: Record<string, unknown> = {}) {
  return {
    userId: TEST_USER_ID,
    kind: "downgrade",
    fromTier: "growth",
    fromCycle: "quarter",
    toTier: "starter",
    toCycle: "quarter",
    fromProductId: CREEM_PRODUCTS["growth:quarter"],
    toProductId: CREEM_PRODUCTS["starter:quarter"],
    status: "confirmed",
    effectiveAt: PERIOD_END,
    snapshotVersion: 1,
    subscriptionId: "sub_1",
    ...overrides,
  } as Parameters<typeof createChangeRequest>[0];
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

describe("one open request per account", () => {
  it("refuses a second request while one is still open", async () => {
    await seedAccount();
    await createChangeRequest(baseRequest());
    await expect(
      createChangeRequest(baseRequest({ idempotencyKey: "key-2" })),
    ).rejects.toThrow();
  });

  it("accepts a new request once the previous one is finished", async () => {
    await seedAccount();
    const first = await createChangeRequest(baseRequest());
    await transitionChangeRequest(first.id, "canceled", { lastError: "customer_undo" });
    const second = await createChangeRequest(baseRequest({ idempotencyKey: "key-2" }));
    expect(second.status).toBe("confirmed");
    expect((await getOpenChangeRequest(TEST_USER_ID))?.id).toBe(second.id);
  });
});

describe("idempotency", () => {
  it("never reuses an idempotency key", async () => {
    await seedAccount();
    const first = await createChangeRequest(baseRequest({ idempotencyKey: "submit-1" }));
    await expect(
      createChangeRequest(baseRequest({ idempotencyKey: "submit-1" })),
    ).rejects.toThrow();
    const found = await findChangeRequestByIdempotencyKey("submit-1");
    expect(found?.id).toBe(first.id);
  });

  it("finds the request again so a double click cannot charge twice", async () => {
    await seedAccount();
    const first = await createChangeRequest(baseRequest({ idempotencyKey: "submit-2" }));
    const again = await findChangeRequestByIdempotencyKey("submit-2");
    expect(again?.id).toBe(first.id);
  });
});

describe("stale browser views", () => {
  it("stores the snapshot version the customer confirmed against", async () => {
    await seedAccount();
    const request = await createChangeRequest(baseRequest({ snapshotVersion: 7 }));
    expect(request.snapshotVersion).toBe(7);
    const [row] = await db
      .select()
      .from(schema.billingChangeRequests)
      .where(eq(schema.billingChangeRequests.id, request.id));
    expect(row.snapshotVersion).toBe(7);
  });

  it("rejects a stale snapshot in the action layer", () => {
    const source = fs.readFileSync(ACTIONS_PATH, "utf8");
    expect(source).toContain("row.rowVersion !== snapshotVersion");
    expect(source).toContain("stale_snapshot");
  });
});

describe("a timed out provider call is never blindly retried", () => {
  it("moves the request to unknown and requires a human decision", async () => {
    await seedAccount();
    const request = await createChangeRequest(
      baseRequest({ kind: "upgrade", status: "awaiting_payment" }),
    );
    const moved = await transitionChangeRequest(request.id, "unknown", {
      lastError: "creem_unreachable",
    });
    expect(moved.ok).toBe(true);
    expect((await getOpenChangeRequest(TEST_USER_ID))).toBeNull();
    // An unknown request may be resolved, but it may not silently start over.
    expect(canTransition("unknown", "awaiting_payment")).toBe(false);
    expect(canTransition("unknown", "scheduled")).toBe(false);
    expect(canTransition("unknown", "needs_support")).toBe(true);
  });

  it("refuses to move a request backwards", async () => {
    await seedAccount();
    const request = await createChangeRequest(baseRequest({ status: "scheduled" }));
    const bad = await transitionChangeRequest(request.id, "draft");
    expect(bad.ok).toBe(false);
    expect(bad.detail).toContain("illegal_transition");
  });
});

describe("scheduled changes", () => {
  it("finds the request that waits for the end of the paid term", async () => {
    await seedAccount();
    const request = await createChangeRequest(baseRequest({ status: "scheduled" }));
    const found = await findScheduledRequest(TEST_USER_ID);
    expect(found?.id).toBe(request.id);
    expect(found?.effectiveAt?.toISOString()).toBe(PERIOD_END.toISOString());
  });

  it("closes the open request when the account is reset", async () => {
    await seedAccount();
    await createChangeRequest(baseRequest({ status: "scheduled" }));
    const closed = await cancelOpenRequests(TEST_USER_ID, "checkout_reset");
    // Only one request can be open at a time, so one is all there is to close.
    expect(closed).toBe(1);
    expect(await getOpenChangeRequest(TEST_USER_ID)).toBeNull();
    expect(await findScheduledRequest(TEST_USER_ID)).toBeNull();
  });
});

describe("administrator isolation", () => {
  it("recognises the protected role", () => {
    expect(isProtectedAdminPlan("admin")).toBe(true);
    expect(isProtectedAdminPlan("user")).toBe(false);
  });

  it("refuses a provider product change for an administrator", async () => {
    await seedAccount({ role: "admin" });
    const result = await handleCreemEvent({
      id: "evt_admin_change",
      eventType: "subscription.update",
      object: {
        id: "sub_1",
        status: "active",
        product: { id: CREEM_PRODUCTS["growth:quarter"], price: 32100 },
        customer: { id: "cus_1", email: "owner@example.com" },
        metadata: { userId: TEST_USER_ID },
        current_period_start_date: PERIOD_START.toISOString(),
        current_period_end_date: PERIOD_END.toISOString(),
      },
    });
    expect(result.ok).toBe(true);
    expect(result.detail).toBe("admin_plan_protected");
    const events = await db.select().from(schema.securityEvents);
    expect(events.some((e) => e.type === "billing.admin_plan_protected")).toBe(true);
  });

  it("refuses a plan change request for an administrator in the action layer", () => {
    const source = fs.readFileSync(ACTIONS_PATH, "utf8");
    expect(source).toContain("isProtectedAdminPlan(currentUser.user.role)");
    expect(source).toContain("admin_plan_protected");
  });
});

describe("Scale is not self-serve", () => {
  it("keeps Scale out of the decision matrix", () => {
    const transitions = allTransitions();
    expect(transitions.length).toBe(36);
    for (const transition of transitions) {
      expect(["starter", "growth"]).toContain(transition.from.tier);
      expect(["starter", "growth"]).toContain(transition.to.tier);
    }
  });

  it("does not resolve a Scale product from the self-serve catalog", () => {
    expect(catalogEntryFromProductId("prod_scale_year")).toBeNull();
  });

  it("treats an unknown product on a contract account as a contract, not an attack", async () => {
    await seedAccount({ billingSource: "contract", stripePriceId: "prod_scale_year" });
    const result = await handleCreemEvent({
      id: "evt_contract_sync",
      eventType: "subscription.update",
      object: {
        id: "sub_1",
        status: "active",
        product: { id: "prod_scale_year", price: 90000 },
        customer: { id: "cus_1", email: "owner@example.com" },
        metadata: { userId: TEST_USER_ID },
        current_period_start_date: PERIOD_START.toISOString(),
        current_period_end_date: PERIOD_END.toISOString(),
      },
    });
    expect(result.ok).toBe(true);
    expect(result.detail).toBe("contract_product");
  });
});

describe("a first purchase is a checkout, not an upgrade", () => {
  it("routes a trial or free account through the checkout path", () => {
    const source = fs.readFileSync(ACTIONS_PATH, "utf8");
    expect(source).toContain("const firstPurchase =");
    expect(source).toContain("startSelfServeCheckout({ userId, orgId, tier, cycle })");
    // The upgrade endpoint is only reached for an existing paid plan.
    expect(source).toContain('if (decision.direction === "upgrade") {');
    expect(source).toContain('updateBehavior: "proration-charge-immediately"');
  });
});
