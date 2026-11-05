import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  emailReplyAddresses,
  emailSenderDomains,
  mailboxConnections,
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
}): Promise<ResourceChoice[]> {
  const selectedKeys = new Set(
    (input.selected ?? []).map((s) => `${s.resourceType}:${s.resourceId}`),
  );
  const choices: ResourceChoice[] = [];

  const connections = await db
    .select({
      id: stripeConnections.id,
      label: stripeConnections.label,
      createdAt: stripeConnections.createdAt,
      status: stripeConnections.status,
      stripeAccountId: stripeConnections.stripeAccountId,
    })
    .from(stripeConnections)
    .where(eq(stripeConnections.orgId, input.orgId));
  const allowedConnections = pickAllowed(connections, input.tier.maxStripeConnections);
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

  const domains = await db
    .select({ id: emailSenderDomains.id, domain: emailSenderDomains.domain, isDefault: emailSenderDomains.isDefault, createdAt: emailSenderDomains.createdAt })
    .from(emailSenderDomains)
    .where(eq(emailSenderDomains.orgId, input.orgId));
  const allowedDomains = pickAllowed(domains, input.tier.maxSendingDomains);
  for (const row of domains) {
    choices.push({
      resourceType: "sending_domain",
      resourceId: row.id,
      label: row.domain,
      withinPlan: allowedDomains.has(row.id),
      selected: selectedKeys.has(`sending_domain:${row.id}`),
    });
  }

  const mailboxes = await db
    .select({ id: mailboxConnections.id, email: mailboxConnections.primaryEmail, createdAt: mailboxConnections.createdAt })
    .from(mailboxConnections)
    .where(eq(mailboxConnections.orgId, input.orgId));
  const allowedMailboxes = pickAllowed(mailboxes, input.tier.maxMailboxConnections);
  for (const row of mailboxes) {
    choices.push({
      resourceType: "mailbox_connection",
      resourceId: row.id,
      label: row.email ?? "Mailbox connection",
      withinPlan: allowedMailboxes.has(row.id),
      selected: selectedKeys.has(`mailbox_connection:${row.id}`),
    });
  }

  const replies = await db
    .select({ id: emailReplyAddresses.id, email: emailReplyAddresses.email, isDefault: emailReplyAddresses.isDefault, createdAt: emailReplyAddresses.createdAt })
    .from(emailReplyAddresses)
    .where(eq(emailReplyAddresses.orgId, input.orgId));
  const allowedReplies = pickAllowed(replies, input.tier.maxReplyToAddresses);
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

function pickAllowed<T extends { id: string; createdAt: Date; isDefault?: boolean | null }>(
  rows: T[],
  max: number,
): Set<string> {
  if (!Number.isFinite(max) || max <= 0) return new Set();
  return new Set(
    [...rows]
      .sort((left, right) => {
        const defaultDelta = Number(Boolean(right.isDefault)) - Number(Boolean(left.isDefault));
        if (defaultDelta !== 0) return defaultDelta;
        const timeDelta = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime();
        return timeDelta !== 0 ? timeDelta : left.id.localeCompare(right.id);
      })
      .slice(0, Math.floor(max))
      .map((row) => row.id),
  );
}

/** Stores the customer's retention choice for a scheduled downgrade. */
export async function saveRetentionChoices(
  orgId: string,
  choices: RetentionInput[],
): Promise<number> {
  let saved = 0;
  for (const choice of choices) {
    await db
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
}): Promise<number> {
  const impact = await listDowngradeImpact({ orgId: input.orgId, tier: input.tier });
  // Resources the customer explicitly chose to keep are never locked. The
  // choice was confirmed before the change was scheduled and it survives, so
  // a later downgrade behaves the same way.
  const retained = new Set(
    (
      await db
        .select({
          resourceType: resourceEntitlementState.resourceType,
          resourceId: resourceEntitlementState.resourceId,
        })
        .from(resourceEntitlementState)
        .where(
          and(
            eq(resourceEntitlementState.orgId, input.orgId),
            eq(resourceEntitlementState.selectedForRetention, true),
          ),
        )
    ).map((row) => `${row.resourceType}:${row.resourceId}`)
  );
  let locked = 0;
  for (const item of impact) {
    if (item.withinPlan) continue;
    if (retained.has(`${item.resourceType}:${item.resourceId}`)) continue;
    const [existing] = await db
      .select({ id: resourceEntitlementState.id })
      .from(resourceEntitlementState)
      .where(
        and(
          eq(resourceEntitlementState.resourceType, item.resourceType),
          eq(resourceEntitlementState.resourceId, item.resourceId),
        ),
      )
      .limit(1);
    if (existing) {
      await db
        .update(resourceEntitlementState)
        .set({ state: "plan_locked", reason: "downgrade", lockAt: new Date(), updatedAt: new Date() })
        .where(eq(resourceEntitlementState.id, existing.id));
    } else {
      await db.insert(resourceEntitlementState).values({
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
export async function clearPlanLocks(orgId: string): Promise<number> {
  const rows = await db
    .select({ id: resourceEntitlementState.id })
    .from(resourceEntitlementState)
    .where(
      and(
        eq(resourceEntitlementState.orgId, orgId),
        eq(resourceEntitlementState.state, "plan_locked"),
      ),
    );
  for (const row of rows) {
    await db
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
): Promise<boolean> {
  const [row] = await db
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
