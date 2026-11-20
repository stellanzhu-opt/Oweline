import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import type { DbExecutor } from "@/db/executor";
import { selectRetainedResources } from "@/lib/plans/retained-resources";
import { TIERS } from "@/lib/plans/gating";
import { OCCUPIED_MAILBOX_STATUSES } from "@/lib/email/mailbox-limits";
import {
  emailReplyAddresses,
  emailSenderDomains,
  mailboxConnections,
  orgs,
  resourceEntitlementState,
  stripeConnections,
} from "@/db/schema";
import type { TierConfig } from "@/lib/plans/gating";

/**
 * Resource locks for a downgrade.
 *
 * When a customer drops to a lower tier, the resources they already created
 * stay readable but stop being a service: no new sends, no new syncs, no
 * new scheduled work. Nothing is deleted. The customer picks which ones to
 * keep before the change takes effect, and the rest are locked when it does.
 */

export type ResourceType = "stripe_connection" | "sending_domain" | "mailbox_connection" | "reply_to";

export interface ResourceChoice {
  resourceType: ResourceType;
  resourceId: string;
  label: string;
  /** True when the current plan can keep this resource active. */
  withinPlan: boolean;
  /** True when the customer selected it to keep. */
  selected: boolean;
}

export interface RetentionInput {
  resourceType: ResourceType;
  resourceId: string;
}

/** Resources that a downgrade would affect, with the current selection. */
export async function listDowngradeImpact(input: {
  orgId: string;
  tier: TierConfig;
  selected?: RetentionInput[];
}, executor: DbExecutor = db): Promise<ResourceChoice[]> {
  const selectedKeys = new Set(
    (input.selected ?? []).map((s) => `${s.resourceType}:${s.resourceId}`),
  );
  const choices: ResourceChoice[] = [];

  const connections = await executor
    .select({
      id: stripeConnections.id,
      label: stripeConnections.label,
      createdAt: stripeConnections.createdAt,
      status: stripeConnections.status,
      stripeAccountId: stripeConnections.stripeAccountId,
    })
    .from(stripeConnections)
    .where(eq(stripeConnections.orgId, input.orgId));
  const allowedConnections = new Set((await selectRetainedResources(connections.filter((row) => row.status === "active" && row.stripeAccountId), input.tier.maxStripeConnections, input.orgId, "stripe_connection", executor)).map((row) => row.id));
  for (const row of connections) {
    if (row.status !== "active" || !row.stripeAccountId) continue;
    choices.push({
      resourceType: "stripe_connection",
      resourceId: row.id,
      label: row.label ?? "Stripe connection",
      withinPlan: allowedConnections.has(row.id),
      selected: selectedKeys.has(`stripe_connection:${row.id}`),
    });
  }

  const domains = await executor
    .select({ id: emailSenderDomains.id, domain: emailSenderDomains.domain, isDefault: emailSenderDomains.isDefault, createdAt: emailSenderDomains.createdAt, releasedAt: emailSenderDomains.releasedAt })
    .from(emailSenderDomains)
    .where(eq(emailSenderDomains.orgId, input.orgId));
  const allowedDomains = new Set((await selectRetainedResources(domains.filter((row) => !row.releasedAt), input.tier.maxSendingDomains, input.orgId, "sending_domain", executor)).map((row) => row.id));
  for (const row of domains) {
    choices.push({
      resourceType: "sending_domain",
      resourceId: row.id,
      label: row.domain,
      withinPlan: allowedDomains.has(row.id),
      selected: selectedKeys.has(`sending_domain:${row.id}`),
    });
  }

  const mailboxes = await executor
    .select({ id: mailboxConnections.id, email: mailboxConnections.primaryEmail, createdAt: mailboxConnections.createdAt, status: mailboxConnections.status })
    .from(mailboxConnections)
    .where(eq(mailboxConnections.orgId, input.orgId));
  const [org] = await executor.select({ defaultMailboxId: orgs.defaultMailboxConnectionId }).from(orgs).where(eq(orgs.id, input.orgId)).limit(1);
  const eligibleMailboxes = mailboxes.filter((row) => OCCUPIED_MAILBOX_STATUSES.includes(row.status as typeof OCCUPIED_MAILBOX_STATUSES[number]))
    .map((row) => ({ ...row, isDefault: row.id === org?.defaultMailboxId }));
  const allowedMailboxes = new Set((await selectRetainedResources(eligibleMailboxes, input.tier.maxMailboxConnections, input.orgId, "mailbox_connection", executor)).map((row) => row.id));
  for (const row of mailboxes) {
    choices.push({
      resourceType: "mailbox_connection",
      resourceId: row.id,
      label: row.email ?? "Mailbox connection",
      withinPlan: allowedMailboxes.has(row.id),
      selected: selectedKeys.has(`mailbox_connection:${row.id}`),
    });
  }

  const replies = await executor
    .select({ id: emailReplyAddresses.id, email: emailReplyAddresses.email, isDefault: emailReplyAddresses.isDefault, createdAt: emailReplyAddresses.createdAt, status: emailReplyAddresses.status })
    .from(emailReplyAddresses)
    .where(eq(emailReplyAddresses.orgId, input.orgId));
  const allowedReplies = new Set((await selectRetainedResources(replies.filter((row) => row.status === "verified"), input.tier.maxReplyToAddresses, input.orgId, "reply_to", executor)).map((row) => row.id));
  for (const row of replies) {
    choices.push({
      resourceType: "reply_to",
      resourceId: row.id,
      label: row.email,
      withinPlan: allowedReplies.has(row.id),
      selected: selectedKeys.has(`reply_to:${row.id}`),
    });
  }

  return choices;
}

/** Stores the customer's retention choice for a scheduled downgrade. */
export async function saveRetentionChoices(
  orgId: string,
  choices: RetentionInput[],
  executor: DbExecutor = db,
): Promise<number> {
  if (executor === db) return db.transaction((tx) => saveRetentionChoices(orgId, choices, tx));
  await executor.execute(sql`select pg_advisory_xact_lock(hashtext(${`retention:${orgId}`}))`);
  const resources = await listDowngradeImpact({ orgId, tier: TIERS.scale }, executor);
  const owned = new Set(resources.map((row) => row.resourceType + ":" + row.resourceId));
  const unique = [...new Map(choices.map((row) => [row.resourceType + ":" + row.resourceId, row])).values()];
  if (unique.some((row) => !owned.has(row.resourceType + ":" + row.resourceId))) throw new Error("Resource does not belong to this workspace");
  await executor.update(resourceEntitlementState).set({ selectedForRetention: false, updatedAt: new Date() }).where(eq(resourceEntitlementState.orgId, orgId));
  let saved = 0;
  for (const choice of unique) {
    await executor
      .insert(resourceEntitlementState)
      .values({
        orgId,
        resourceType: choice.resourceType,
        resourceId: choice.resourceId,
        state: "active",
        selectedForRetention: true,
        unlockCondition: "plan_allows",
      })
      .onConflictDoUpdate({
        target: [resourceEntitlementState.resourceType, resourceEntitlementState.resourceId],
        set: {
          selectedForRetention: true,
          updatedAt: new Date(),
        },
        setWhere: eq(resourceEntitlementState.orgId, orgId),
      });
    saved += 1;
  }
  return saved;
}

/**
 * Locks the resources that do not fit the new tier. Called once, when the
 * scheduled change takes effect. Locks are reversible: an upgrade clears the
 * plan lock and keeps every other reason.
 */
export async function applyDowngradeLocks(input: {
  orgId: string;
  tier: TierConfig;
}, executor: DbExecutor = db): Promise<number> {
  const impact = await listDowngradeImpact({ orgId: input.orgId, tier: input.tier }, executor);
  let locked = 0;
  for (const item of impact) {
    if (item.withinPlan) {
      await executor.update(resourceEntitlementState)
        .set({ state: "active", reason: null, lockAt: null, updatedAt: new Date() })
        .where(and(
          eq(resourceEntitlementState.orgId, input.orgId),
          eq(resourceEntitlementState.resourceType, item.resourceType),
          eq(resourceEntitlementState.resourceId, item.resourceId),
          eq(resourceEntitlementState.state, "plan_locked"),
        ));
      continue;
    }
    const [existing] = await executor
      .select({ id: resourceEntitlementState.id })
      .from(resourceEntitlementState)
      .where(
        and(
          eq(resourceEntitlementState.resourceType, item.resourceType),
          eq(resourceEntitlementState.resourceId, item.resourceId),
          eq(resourceEntitlementState.orgId, input.orgId),
        ),
      )
      .limit(1);
    if (existing) {
      await executor
        .update(resourceEntitlementState)
        .set({ state: "plan_locked", reason: "downgrade", lockAt: new Date(), updatedAt: new Date() })
        .where(eq(resourceEntitlementState.id, existing.id));
    } else {
      await executor.insert(resourceEntitlementState).values({
        orgId: input.orgId,
        resourceType: item.resourceType,
        resourceId: item.resourceId,
        state: "plan_locked",
        reason: "downgrade",
        lockAt: new Date(),
        selectedForRetention: false,
        unlockCondition: "plan_allows",
      });
    }
    locked += 1;
  }
  return locked;
}

/** Clears plan locks after an upgrade. Security and user locks stay. */
export async function clearPlanLocks(orgId: string, executor: DbExecutor = db): Promise<number> {
  const rows = await executor
    .select({ id: resourceEntitlementState.id })
    .from(resourceEntitlementState)
    .where(
      and(
        eq(resourceEntitlementState.orgId, orgId),
        eq(resourceEntitlementState.state, "plan_locked"),
      ),
    );
  for (const row of rows) {
    await executor
      .update(resourceEntitlementState)
      .set({ state: "active", reason: null, lockAt: null, updatedAt: new Date() })
      .where(eq(resourceEntitlementState.id, row.id));
  }
  return rows.length;
}

/** True when a resource is currently locked out by the plan. */
export async function isResourcePlanLocked(
  resourceType: ResourceType,
  resourceId: string,
  executor: DbExecutor = db,
): Promise<boolean> {
  const [row] = await executor
    .select({ state: resourceEntitlementState.state })
    .from(resourceEntitlementState)
    .where(
      and(
        eq(resourceEntitlementState.resourceType, resourceType),
        eq(resourceEntitlementState.resourceId, resourceId),
        eq(resourceEntitlementState.state, "plan_locked"),
      ),
    )
    .limit(1);
  return Boolean(row);
}
