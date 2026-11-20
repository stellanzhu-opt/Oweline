import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  TEST_ORG_ID,
  TEST_USER_ID,
  createBillingTestDb,
  type BillingTestDb,
} from "./helpers/billing-db";
import { db } from "@/db";
import * as schema from "@/db/schema";
import {
  applyDowngradeLocks,
  clearPlanLocks,
  isResourcePlanLocked,
  listDowngradeImpact,
  saveRetentionChoices,
  type ResourceType,
} from "@/lib/billing/resource-locks";
import { evaluateAccess } from "@/lib/plans/entitlements";
import { READ_ONLY_TIER, TIERS } from "@/lib/plans/gating";

/**
 * A downgrade must not delete anything. Resources that no longer fit the
 * plan are locked and stay readable; the customer picks in advance which
 * over-limit resources they want to keep. Data export, account deletion and
 * credential revocation are never locked by a paywall.
 */

const DAY_MS = 86_400_000;
const NOW = new Date();

let testDb: BillingTestDb;

async function resetDb(): Promise<void> {
  await db.delete(schema.resourceEntitlementState);
  await db.delete(schema.emailReplyAddresses);
  await db.delete(schema.emailSenderDomains);
  await db.delete(schema.mailboxConnections);
  await db.delete(schema.stripeConnections);
  await db.delete(schema.orgs);
  await db.delete(schema.users);
}

async function seedResources(): Promise<{
  connections: string[];
  domains: string[];
  mailboxes: string[];
  replies: string[];
}> {
  await db.insert(schema.users).values({
    id: TEST_USER_ID,
    email: "owner@example.com",
    emailNormalized: "owner@example.com",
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

  const connections = [
    "11111111-1111-4111-8111-000000000001",
    "11111111-1111-4111-8111-000000000002",
    "11111111-1111-4111-8111-000000000003",
  ];
  for (const [index, id] of connections.entries()) {
    await db.insert(schema.stripeConnections).values({
      id,
      orgId: TEST_ORG_ID,
      label: `Connection ${index + 1}`,
      stripeAccountId: `acct_${index + 1}`,
      status: "active",
      createdAt: new Date(NOW.getTime() - (10 - index) * DAY_MS),
    });
  }

  const domains = [
    "22222222-2222-4222-8222-000000000001",
    "22222222-2222-4222-8222-000000000002",
  ];
  for (const [index, id] of domains.entries()) {
    await db.insert(schema.emailSenderDomains).values({
      id,
      orgId: TEST_ORG_ID,
      domain: `billing-${index + 1}.example.com`,
      status: "verified",
      createdAt: new Date(NOW.getTime() - (10 - index) * DAY_MS),
    });
  }

  const mailboxes = [
    "33333333-3333-4333-8333-000000000001",
    "33333333-3333-4333-8333-000000000002",
  ];
  for (const [index, id] of mailboxes.entries()) {
    await db.insert(schema.mailboxConnections).values({
      id,
      orgId: TEST_ORG_ID,
      userId: TEST_USER_ID,
      provider: "google",
      providerSubject: `google-sub-${index + 1}`,
      issuer: "https://accounts.google.com",
      primaryEmail: `sales${index + 1}@example.com`,
      emailNorm: `sales${index + 1}@example.com`,
      status: "active",
      createdAt: new Date(NOW.getTime() - (10 - index) * DAY_MS),
    });
  }

  const replies = [
    "44444444-4444-4444-8444-000000000001",
    "44444444-4444-4444-8444-000000000002",
    "44444444-4444-4444-8444-000000000003",
  ];
  for (const [index, id] of replies.entries()) {
    await db.insert(schema.emailReplyAddresses).values({
      id,
      orgId: TEST_ORG_ID,
      email: index === 0 ? "billing@example.com" : `finance${index}@example.com`,
      emailNorm: index === 0 ? "billing@example.com" : `finance${index}@example.com`,
      status: "verified",
      verifiedAt: new Date(),
      isDefault: index === 0,
      createdAt: new Date(NOW.getTime() - (10 - index) * DAY_MS),
    });
  }

  return { connections, domains, mailboxes, replies };
}

beforeAll(async () => {
  testDb = await createBillingTestDb();
}, 60_000);

afterAll(async () => {
  await testDb?.cleanup();
});

beforeEach(async () => {
  await resetDb();
});

describe("what a downgrade would affect", () => {
  it("marks the resources that no longer fit the plan", async () => {
    await seedResources();
    const impact = await listDowngradeImpact({ orgId: TEST_ORG_ID, tier: TIERS.starter });

    const connections = impact.filter((c) => c.resourceType === "stripe_connection");
    expect(connections).toHaveLength(3);
    expect(connections.filter((c) => c.withinPlan)).toHaveLength(1);

    const domains = impact.filter((c) => c.resourceType === "sending_domain");
    expect(domains).toHaveLength(2);
    expect(domains.every((d) => !d.withinPlan)).toBe(true);

    const mailboxes = impact.filter((c) => c.resourceType === "mailbox_connection");
    expect(mailboxes).toHaveLength(2);
    expect(mailboxes.every((m) => !m.withinPlan)).toBe(true);

    const replies = impact.filter((c) => c.resourceType === "reply_to");
    expect(replies).toHaveLength(3);
    expect(replies.filter((r) => r.withinPlan)).toHaveLength(1);
    // The default Reply-To is the one that stays.
    expect(replies.find((r) => r.withinPlan)?.resourceId).toBe(
      "44444444-4444-4444-8444-000000000001",
    );
  });
});

describe("the customer chooses what to keep", () => {
  it("replaces old choices, rejects foreign IDs and retains a chosen Stripe connection within the cap", async () => {
    const ids = await seedResources();
    await saveRetentionChoices(TEST_ORG_ID, [{ resourceType: "stripe_connection", resourceId: ids.connections[0] }]);
    await saveRetentionChoices(TEST_ORG_ID, [{ resourceType: "stripe_connection", resourceId: ids.connections[2] }]);
    await expect(saveRetentionChoices(TEST_ORG_ID, [{ resourceType: "stripe_connection", resourceId: "00000000-0000-4000-8000-999999999999" }])).rejects.toThrow();
    await applyDowngradeLocks({ orgId: TEST_ORG_ID, tier: TIERS.starter });
    expect(await isResourcePlanLocked("stripe_connection", ids.connections[2])).toBe(false);
    expect(await isResourcePlanLocked("stripe_connection", ids.connections[0])).toBe(true);
  });
  it("records the choice and shows it in the impact list", async () => {
    const ids = await seedResources();
    await saveRetentionChoices(TEST_ORG_ID, [
      { resourceType: "sending_domain", resourceId: ids.domains[0] },
      { resourceType: "mailbox_connection", resourceId: ids.mailboxes[0] },
    ]);

    const impact = await listDowngradeImpact({
      orgId: TEST_ORG_ID,
      tier: TIERS.starter,
      selected: [
        { resourceType: "sending_domain", resourceId: ids.domains[0] },
        { resourceType: "mailbox_connection", resourceId: ids.mailboxes[0] },
      ],
    });
    expect(
      impact.find((i) => i.resourceType === "sending_domain" && i.resourceId === ids.domains[0])
        ?.selected,
    ).toBe(true);
    expect(
      impact.find((i) => i.resourceType === "mailbox_connection" && i.resourceId === ids.mailboxes[0])
        ?.selected,
    ).toBe(true);
  });

  it("locks only the resources that were not kept", async () => {
    const ids = await seedResources();
    await saveRetentionChoices(TEST_ORG_ID, [
      { resourceType: "sending_domain", resourceId: ids.domains[0] },
      { resourceType: "mailbox_connection", resourceId: ids.mailboxes[0] },
    ]);

    const locked = await applyDowngradeLocks({ orgId: TEST_ORG_ID, tier: TIERS.starter });
    expect(locked).toBeGreaterThan(0);

    // Starter cannot retain paid-only domains or mailboxes, even if selected.
    expect(await isResourcePlanLocked("sending_domain", ids.domains[0])).toBe(true);
    expect(await isResourcePlanLocked("mailbox_connection", ids.mailboxes[0])).toBe(true);
    // The rest are locked, not deleted.
    expect(await isResourcePlanLocked("sending_domain", ids.domains[1])).toBe(true);
    expect(await isResourcePlanLocked("mailbox_connection", ids.mailboxes[1])).toBe(true);
    expect(await isResourcePlanLocked("stripe_connection", ids.connections[1])).toBe(true);
    expect(await isResourcePlanLocked("reply_to", ids.replies[2])).toBe(true);
  });

  it("never deletes a resource", async () => {
    const ids = await seedResources();
    await applyDowngradeLocks({ orgId: TEST_ORG_ID, tier: TIERS.starter });

    const connections = await db.select().from(schema.stripeConnections);
    expect(connections).toHaveLength(3);
    const domains = await db.select().from(schema.emailSenderDomains);
    expect(domains).toHaveLength(2);
    const mailboxes = await db.select().from(schema.mailboxConnections);
    expect(mailboxes).toHaveLength(2);
    const replies = await db.select().from(schema.emailReplyAddresses);
    expect(replies).toHaveLength(3);
    expect(ids.connections).toHaveLength(3);
  });
});

describe("an upgrade releases the locks", () => {
  it("clears the plan locks and keeps the resources usable", async () => {
    const ids = await seedResources();
    await applyDowngradeLocks({ orgId: TEST_ORG_ID, tier: TIERS.starter });
    expect(await isResourcePlanLocked("stripe_connection", ids.connections[1])).toBe(true);

    const released = await clearPlanLocks(TEST_ORG_ID);
    expect(released).toBeGreaterThan(0);
    expect(await isResourcePlanLocked("stripe_connection", ids.connections[1])).toBe(false);
    expect(await isResourcePlanLocked("sending_domain", ids.domains[1])).toBe(false);
    expect(await isResourcePlanLocked("reply_to", ids.replies[2])).toBe(false);
  });
});

describe("data rights are never locked", () => {
  it("only ever locks the four managed resource types", async () => {
    await seedResources();
    await applyDowngradeLocks({ orgId: TEST_ORG_ID, tier: TIERS.starter });
    const rows = await db.select().from(schema.resourceEntitlementState);
    const types = new Set(rows.map((r) => r.resourceType));
    const allowed: ResourceType[] = [
      "stripe_connection",
      "sending_domain",
      "mailbox_connection",
      "reply_to",
    ];
    for (const type of types) {
      expect(allowed).toContain(type as ResourceType);
    }
  });

  it("keeps the basic data export available in every tier", () => {
    const usage = { monthlyInvoiceVolumeUsd: 0, invoiceCapUsd: 0 };
    expect(evaluateAccess(READ_ONLY_TIER, "export", usage).allowed).toBe(true);
    expect(evaluateAccess(TIERS.starter, "export", usage).allowed).toBe(true);
    // A shared report link is a paid feature and stops on a lower plan.
    expect(TIERS.starter.reportExport).toBe(false);
    expect(TIERS.growth.reportExport).toBe(true);
  });

  it("lets the customer revoke a mailbox credential in any state", () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), "src/app/actions.ts"),
      "utf8",
    );
    const start = source.indexOf("export async function disconnectMailboxAction(");
    const body = source.slice(start, source.indexOf("export async function", start + 10));
    // Revoking a credential is a data right, not a paid feature: it must not
    // sit behind the tenant capability gate.
    expect(body).not.toContain("requireOrgCapability(");
    expect(body).toContain("revokedAt");
  });
});
