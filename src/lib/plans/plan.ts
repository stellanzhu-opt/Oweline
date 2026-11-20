import { eq } from "drizzle-orm";
import { activeAdminPlanGrant } from "@/lib/billing/admin-grants";
import { db } from "@/db";
import { orgs, plansBilling, users } from "@/db/schema";
import { DEMO_USER_ID } from "@/db/seed";
import {
  PLAN_GRACE_DAYS,
  READ_ONLY_TIER,
  TIERS,
  TRIAL_DAYS,
  resolvePlanRow,
  type TierConfig,
} from "./gating";
import { isProtectedAdminPlan } from "./access-policy";
import {
  listEntitlementWindows,
  pickActiveSegment,
  tierFromSegment,
} from "@/lib/billing/entitlements";

export type PlanState = "trial" | "trial_expired" | "paid" | "demo_free" | "read_only" | "none";

const DAY_MS = 86_400_000;

function billingRowFor(userId: string) {
  return db
    .select({
      plan: plansBilling.plan,
      status: plansBilling.status,
      trialEndsAt: plansBilling.trialEndsAt,
      pastDueSince: plansBilling.pastDueSince,
      currentPeriodEnd: plansBilling.currentPeriodEnd,
      cancelAtPeriodEnd: plansBilling.cancelAtPeriodEnd,
      billingHold: plansBilling.billingHold,
      lastSyncedAt: plansBilling.lastSyncedAt,
    })
    .from(plansBilling)
    .where(eq(plansBilling.userId, userId))
    .limit(1);
}

/**
 * The tier the account may use right now.
 *
 * Order matters and never changes:
 * 1. The administrator role wins. It is a server-side fact and cannot be
 *    changed by a provider event, a stale sync or a hand-written segment.
 * 2. A paid entitlement window that covers now wins. Windows are append-only,
 *    so the window that applied at any past moment is still readable.
 * 3. An account without any window is still on the legacy model and keeps
 *    its original behaviour, so a deploy never locks out existing customers.
 * 4. Everything else is read-only.
 */
export async function resolveEffectiveTier(userId: string, now = new Date()): Promise<TierConfig> {
  const [owner] = await db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (owner && isProtectedAdminPlan(owner.role)) return TIERS.scale;

  const [row] = await billingRowFor(userId);
  // A billing hold (an open dispute) stops the workspace immediately,
  // regardless of which paid window would otherwise apply.
  if (row?.billingHold) return READ_ONLY_TIER;
  const windows = await listEntitlementWindows(userId);
  const active = pickActiveSegment(windows, now);
  // Paid and contract windows always win over an operator grant.
  if (active && active.source !== "trial") return tierFromSegment(active);
  // A past-due account keeps the tier it paid for during the grace window.
  if (
    windows.length > 0 &&
    row?.status === "past_due" &&
    row.pastDueSince &&
    now.getTime() <= row.pastDueSince.getTime() + PLAN_GRACE_DAYS * DAY_MS
  ) {
    const last = windows
      .filter((w) => w.source !== "trial")
      .sort((a, b) => b.validFrom.getTime() - a.validFrom.getTime())[0];
    if (last) return tierFromSegment(last);
  }
  // Operator grants only fill gaps: they never replace what a customer paid for.
  const legacy = windows.length === 0
    ? resolvePlanRow(row, now, { isDemo: userId === DEMO_USER_ID })
    : null;
  if (legacy && ['starter', 'growth', 'scale'].includes(legacy.id)) return legacy;
  const grant = await activeAdminPlanGrant(userId, now);
  if (grant) return TIERS[grant.tier] ?? READ_ONLY_TIER;
  if (active) return tierFromSegment(active);
  if (windows.length > 0) return READ_ONLY_TIER;
  return legacy ?? READ_ONLY_TIER;
}

/** Resolve the effective tier for a user (lazily downgrades expired trials). */
export async function getUserTier(userId: string, now = new Date()): Promise<TierConfig> {
  return resolveEffectiveTier(userId, now);
}

/** Resolve the tier for an org via its owner's billing row. */
export async function getOrgTier(orgId: string, now = new Date()): Promise<{ tier: TierConfig; ownerUserId: string }> {
  const [row] = await db
    .select({ ownerUserId: orgs.ownerUserId })
    .from(orgs)
    .where(eq(orgs.id, orgId))
    .limit(1);
  if (!row) return { tier: READ_ONLY_TIER, ownerUserId: "" };
  const tier = await resolveEffectiveTier(row.ownerUserId, now);
  return { tier, ownerUserId: row.ownerUserId };
}

export function isReadOnly(tier: TierConfig): boolean {
  return tier.id === "read_only";
}

/** Days left in trial (null when not on trial). Negative means expired. */
export function trialDaysLeft(trialEndsAt: Date | null, now = new Date()): number | null {
  if (!trialEndsAt) return null;
  return Math.ceil((trialEndsAt.getTime() - now.getTime()) / DAY_MS);
}

/** Initialize a 14-day no-credit-card trial row for a new signup. */
export function newTrialRow(): { plan: string; status: "active"; trialEndsAt: Date; currentPeriodEnd: Date } {
  const ends = new Date(Date.now() + TRIAL_DAYS * 86_400_000);
  return { plan: "trial", status: "active", trialEndsAt: ends, currentPeriodEnd: ends };
}

