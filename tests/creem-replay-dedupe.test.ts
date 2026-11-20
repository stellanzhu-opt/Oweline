import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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
import { handleCreemEvent } from "@/lib/billing/creem-events";
import { listEntitlementWindows } from "@/lib/billing/entitlements";
import { sendAuthEmail } from "@/lib/email/auth-mail";

/**
 * Replay safety for Creem deliveries.
 *
 * Creem retries with the same event id and an operator can resend a delivery
 * with a new event id. Neither may create a second organization, a second
 * entitlement window or reset a usage counter. Authentication mail must also
 * keep working while business sending is paused, otherwise a user who cannot
 * receive a verification code cannot sign up at all.
 */

const DAY_MS = 86_400_000;
const NOW = new Date();
const PERIOD_START = new Date(NOW.getTime() - 30 * DAY_MS);
const PERIOD_END = new Date(NOW.getTime() + 60 * DAY_MS);
const TRANSACTION_ID = "txn_replay_1";

let testDb: BillingTestDb;

function subscriptionPayload(): Record<string, unknown> {
  return {
    id: "sub_replay_1",
    status: "active",
    product: { id: CREEM_PRODUCTS["starter:quarter"], price: 13200 },
    customer: { id: "cus_replay_1", email: "owner@example.com" },
    metadata: { userId: TEST_USER_ID },
    current_period_start_date: PERIOD_START.toISOString(),
    current_period_end_date: PERIOD_END.toISOString(),
    last_transaction: {
      id: TRANSACTION_ID,
      amount: 13200,
      paid_amount: 13200,
      currency: "USD",
      status: "paid",
    },
  };
}

async function seedAccount(): Promise<void> {
  await db.insert(schema.users).values({
    id: TEST_USER_ID,
    email: "owner@example.com",
    emailNormalized: "owner@example.com",
    name: "Owner",
    role: "user",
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
    status: "active",
    currentPeriodStart: PERIOD_START,
    currentPeriodEnd: PERIOD_END,
    rowVersion: 1,
  });
}

async function providerEventCount(): Promise<number> {
  const rows = await db.select({ id: schema.providerEvents.id }).from(schema.providerEvents);
  return rows.length;
}

beforeAll(async () => {
  withCreemProducts();
  testDb = await createBillingTestDb();
}, 60_000);

afterAll(async () => {
  await testDb.cleanup();
});

beforeEach(async () => {
  await db.delete(schema.systemMailLog);
  await db.delete(schema.entitlementSegments);
  await db.delete(schema.billingTransactions);
  await db.delete(schema.securityEvents);
  await db.delete(schema.providerEvents);
  await db.delete(schema.plansBilling);
  await db.delete(schema.orgs);
  await db.delete(schema.users);
  await seedAccount();
});

describe("creem replay safety", () => {
  it("treats a repeated event id as a duplicate without a second marker row", async () => {
    const payload = subscriptionPayload();
    const first = await handleCreemEvent({
      id: "evt_replay_same_id",
      eventType: "subscription.paid",
      object: payload,
    });
    expect(first.ok, JSON.stringify(first)).toBe(true);
    const afterFirst = await providerEventCount();

    const second = await handleCreemEvent({
      id: "evt_replay_same_id",
      eventType: "subscription.paid",
      object: payload,
    });
    expect(second.ok).toBe(true);
    expect(second.duplicate).toBe(true);
    expect(await providerEventCount()).toBe(afterFirst);
  });

  it("does not grant a second entitlement when the same transaction is resent with a new event id", async () => {
    const payload = subscriptionPayload();
    const first = await handleCreemEvent({
      id: "evt_replay_first",
      eventType: "subscription.paid",
      object: payload,
    });
    expect(first.ok, JSON.stringify(first)).toBe(true);
    const windowsBefore = await listEntitlementWindows(TEST_USER_ID);
    const orgsBefore = await db.select({ id: schema.orgs.id }).from(schema.orgs);

    const resent = await handleCreemEvent({
      id: "evt_replay_second",
      eventType: "subscription.paid",
      object: payload,
    });
    expect(resent.ok).toBe(true);

    const windowsAfter = await listEntitlementWindows(TEST_USER_ID);
    expect(windowsAfter).toHaveLength(windowsBefore.length);
    expect(windowsAfter[0]?.reference).toBe(windowsBefore[0]?.reference);
    expect(windowsAfter[0]?.tier).toBe(windowsBefore[0]?.tier);
    const orgsAfter = await db.select({ id: schema.orgs.id }).from(schema.orgs);
    expect(orgsAfter).toHaveLength(orgsBefore.length);
  });

  it("keeps authentication mail working while business sending is paused", async () => {
    const previous = process.env.BUSINESS_SEND_ENABLED;
    const previousMode = process.env.AUTH_MAIL_MODE;
    process.env.BUSINESS_SEND_ENABLED = "false";
    process.env.AUTH_MAIL_MODE = "mock";
    try {
      await sendAuthEmail({
        to: "owner@example.com",
        subject: "Your verification code",
        html: "<p>123456</p>",
        template: "verification_code",
      });
      const logged = await db.select().from(schema.systemMailLog);
      expect(logged.length).toBeGreaterThan(0);
    } finally {
      if (previous === undefined) delete process.env.BUSINESS_SEND_ENABLED;
      else process.env.BUSINESS_SEND_ENABLED = previous;
      if (previousMode === undefined) delete process.env.AUTH_MAIL_MODE;
      else process.env.AUTH_MAIL_MODE = previousMode;
    }
  });
});
