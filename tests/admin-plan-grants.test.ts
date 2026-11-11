import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { createBillingTestDb, TEST_ORG_ID, TEST_USER_ID } from "./helpers/billing-db";
import {
  activeAdminPlanGrant,
  grantAdminPlan,
  listAdminPlanGrants,
  revokeAdminPlanGrants,
} from "@/lib/billing/admin-grants";
import { resolveEffectiveTier } from "@/lib/plans/plan";
import { openEntitlementWindow, resolveEntitlementTier } from "@/lib/billing/entitlements";

const DAY_MS = 86_400_000;
const NOW = new Date();

async function resetDb(): Promise<void> {
  await db.delete(schema.adminPlanGrants);
  await db.delete(schema.entitlementSegments);
  await db.delete(schema.plansBilling);
  await db.delete(schema.securityEvents);
  await db.delete(schema.orgs);
  await db.delete(schema.users);
}

async function seedUser(role = "user"): Promise<void> {
  await db.insert(schema.users).values({
    id: TEST_USER_ID,
    email: "owner@example.com",
    emailNormalized: "owner@example.com",
    name: "Owner",
    role,
    emailVerifiedAt: new Date(),
  });
}

async function seedOrg(): Promise<void> {
  await db.insert(schema.orgs).values({
    id: TEST_ORG_ID,
    ownerUserId: TEST_USER_ID,
    name: "Acme",
    brandName: "Acme",
    replyToEmail: "billing@example.com",
    replyToVerifiedAt: new Date(),
  });
}

let testDb: Awaited<ReturnType<typeof createBillingTestDb>>;

beforeAll(async () => {
  testDb = await createBillingTestDb();
}, 60_000);

afterAll(async () => {
  await testDb?.cleanup();
});

beforeEach(async () => {
  await resetDb();
});

describe("admin plan grants", () => {
  it("fills the gap when there is no paid entitlement", async () => {
    await seedUser();
    await grantAdminPlan({
      userId: TEST_USER_ID,
      tier: "growth",
      startsAt: new Date(NOW.getTime() - DAY_MS),
      endsAt: new Date(NOW.getTime() + 30 * DAY_MS),
      createdBy: TEST_USER_ID,
    });
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe("growth");
    expect((await resolveEntitlementTier(TEST_USER_ID)).tier.id).toBe("growth");
    expect(await db.select().from(schema.plansBilling)).toEqual([]);
    expect(await db.select().from(schema.entitlementSegments)).toEqual([]);
  });

  it("lets a paid entitlement win over an operator grant", async () => {
    await seedUser();
    await seedOrg();
    await grantAdminPlan({
      userId: TEST_USER_ID,
      tier: "growth",
      startsAt: new Date(NOW.getTime() - DAY_MS),
      endsAt: new Date(NOW.getTime() + 30 * DAY_MS),
      createdBy: TEST_USER_ID,
    });
    await openEntitlementWindow({
      userId: TEST_USER_ID,
      tier: "starter",
      cycle: "month",
      validFrom: new Date(NOW.getTime() - DAY_MS),
      validUntil: new Date(NOW.getTime() + 30 * DAY_MS),
      source: "payment",
      reference: "txn_1",
    });
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe("starter");
    expect((await resolveEntitlementTier(TEST_USER_ID)).tier.id).toBe("starter");
    expect(await db.select().from(schema.plansBilling)).toEqual([]);
  });

  it("expires back to read-only after the grant window ends", async () => {
    await seedUser();
    await grantAdminPlan({
      userId: TEST_USER_ID,
      tier: "starter",
      startsAt: new Date(NOW.getTime() - 10 * DAY_MS),
      endsAt: new Date(NOW.getTime() - DAY_MS),
      createdBy: TEST_USER_ID,
    });
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe("read_only");
    expect(await activeAdminPlanGrant(TEST_USER_ID)).toBeNull();
  });

  it("truncates an overlapping grant instead of keeping two active", async () => {
    await seedUser();
    await grantAdminPlan({
      userId: TEST_USER_ID,
      tier: "growth",
      startsAt: new Date(NOW.getTime() - DAY_MS),
      endsAt: new Date(NOW.getTime() + 30 * DAY_MS),
      createdBy: TEST_USER_ID,
    });
    const futureStart = new Date(NOW.getTime() + 10 * DAY_MS);
    await grantAdminPlan({
      userId: TEST_USER_ID,
      tier: "starter",
      startsAt: futureStart,
      endsAt: new Date(NOW.getTime() + 40 * DAY_MS),
      createdBy: TEST_USER_ID,
    });
    const grants = await listAdminPlanGrants(TEST_USER_ID);
    const old = grants.find((grant) => grant.tier === "growth");
    expect(old?.endsAt.toISOString()).toBe(futureStart.toISOString());
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe("growth");
  });

  it("keeps the protected admin role at scale regardless of a grant", async () => {
    await seedUser("admin");
    await grantAdminPlan({
      userId: TEST_USER_ID,
      tier: "starter",
      startsAt: new Date(NOW.getTime() - DAY_MS),
      endsAt: new Date(NOW.getTime() + 30 * DAY_MS),
      createdBy: TEST_USER_ID,
    });
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe("scale");
  });

  it("revokes active grants and leaves the audit row intact", async () => {
    await seedUser();
    const id = await grantAdminPlan({
      userId: TEST_USER_ID,
      tier: "growth",
      startsAt: new Date(NOW.getTime() - DAY_MS),
      endsAt: new Date(NOW.getTime() + 30 * DAY_MS),
      createdBy: TEST_USER_ID,
    });
    expect(await revokeAdminPlanGrants(TEST_USER_ID)).toBe(1);
    expect(await activeAdminPlanGrant(TEST_USER_ID)).toBeNull();
    const [row] = await db.select().from(schema.adminPlanGrants).where(eq(schema.adminPlanGrants.id, id));
    const revokedAt = row?.endsAt.getTime() ?? 0;
    expect(revokedAt).toBeGreaterThanOrEqual(NOW.getTime() - DAY_MS);
    expect(revokedAt).toBeLessThanOrEqual(Date.now() + 5000);
  });
});
