import { eq } from "drizzle-orm";
import { db } from "@/db";
import { orgs, plansBilling } from "@/db/schema";
import { TRIAL_DAYS, READ_ONLY_TIER, resolvePlanRow, type TierConfig } from "./gating";

export type PlanState = "trial" | "trial_expired" | "paid" | "demo_free" | "read_only" | "none";

/** Resolve the effective tier for a user (lazily downgrades expired trials). */
export async function getUserTier(userId: string, now = new Date()): Promise<TierConfig> {
  const [row] = await db
    .select({ plan: plansBilling.plan, status: plansBilling.status, trialEndsAt: plansBilling.trialEndsAt })
    .from(plansBilling)
    .where(eq(plansBilling.userId, userId))
    .limit(1);
  return resolvePlanRow(row, now);
}

/** Resolve the tier for an org via its owner's billing row. */
export async function getOrgTier(orgId: string, now = new Date()): Promise<{ tier: TierConfig; ownerUserId: string }> {
  const [row] = await db
    .select({
      plan: plansBilling.plan,
      status: plansBilling.status,
      trialEndsAt: plansBilling.trialEndsAt,
      ownerUserId: orgs.ownerUserId,
    })
    .from(orgs)
    .leftJoin(plansBilling, eq(plansBilling.userId, orgs.ownerUserId))
    .where(eq(orgs.id, orgId))
    .limit(1);
  if (!row) return { tier: READ_ONLY_TIER, ownerUserId: "" };
  return { tier: resolvePlanRow(row, now), ownerUserId: row.ownerUserId };
}

export function isReadOnly(tier: TierConfig): boolean {
  return tier.id === "read_only";
}

/** Days left in trial (null when not on trial). Negative means expired. */
export function trialDaysLeft(trialEndsAt: Date | null, now = new Date()): number | null {
  if (!trialEndsAt) return null;
  return Math.ceil((trialEndsAt.getTime() - now.getTime()) / 86_400_000);
}

/** Initialize a 14-day no-credit-card trial row for a new signup. */
export function newTrialRow(): { plan: string; status: "active"; trialEndsAt: Date; currentPeriodEnd: Date } {
  const ends = new Date(Date.now() + TRIAL_DAYS * 86_400_000);
  return { plan: "trial", status: "active", trialEndsAt: ends, currentPeriodEnd: ends };
}