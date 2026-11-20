import { and, eq, gt, isNull, lte, or } from "drizzle-orm";
import { db } from "@/db";
import { lockBillingUser, type DbExecutor } from '@/db/executor';
import { activeAdminPlanGrant } from "@/lib/billing/admin-grants";
import { entitlementSegments, users } from "@/db/schema";
import {
  READ_ONLY_TIER,
  TIERS,
  TRIAL_TIER,
  type PaidTierId,
  type TierConfig,
} from "@/lib/plans/gating";
import { isProtectedAdminPlan } from "@/lib/plans/access-policy";

/**
 * Entitlement windows are the only thing that grants a paid tier.
 *
 * A window exists because someone paid (payment), because the account is on
 * a trial (trial), because a contract says so (contract) or because the
 * platform granted it (admin). Windows are append-only: closing one never
 * rewrites what was granted earlier.
 */

export type EntitlementSource = "trial" | "payment" | "contract" | "admin" | "downgrade_effect";

export interface EntitlementWindow {
  id: string;
  tier: string;
  cycle: string | null;
  validFrom: Date;
  validUntil: Date | null;
  source: string;
  reference: string | null;
}

export interface EntitlementTierResult {
  tier: TierConfig;
  /** The window that produced the tier, when one exists. */
  segment: EntitlementWindow | null;
  /** True when the tier comes from the protected administrator role. */
  protectedAdmin: boolean;
}

export function pickActiveSegment(
  segments: EntitlementWindow[],
  now: Date,
): EntitlementWindow | null {
  const active = segments
    .filter((s) => s.validFrom.getTime() <= now.getTime())
    .filter((s) => !s.validUntil || s.validUntil.getTime() > now.getTime())
    .sort((a, b) => b.validFrom.getTime() - a.validFrom.getTime());
  return active[0] ?? null;
}

export function tierFromSegment(segment: EntitlementWindow): TierConfig {
  if (segment.tier === "trial") return TRIAL_TIER;
  const tier = TIERS[segment.tier as PaidTierId];
  return tier ?? READ_ONLY_TIER;
}

export async function listEntitlementWindows(userId: string, executor: DbExecutor = db): Promise<EntitlementWindow[]> {
  const rows = await executor
    .select()
    .from(entitlementSegments)
    .where(eq(entitlementSegments.userId, userId));
  return rows.map((row) => ({
    id: row.id,
    tier: row.tier,
    cycle: row.cycle,
    validFrom: row.validFrom,
    validUntil: row.validUntil,
    source: row.source,
    reference: row.reference,
  }));
}

export async function hasEntitlementWindows(userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: entitlementSegments.id })
    .from(entitlementSegments)
    .where(eq(entitlementSegments.userId, userId))
    .limit(1);
  return rows.length > 0;
}

/**
 * Opens a new entitlement window. Any window that is still open for the same
 * tier and cycle is closed at the start of the new one so a customer never
 * holds two overlapping paid tiers at once.
 */
export async function openEntitlementWindow(input: {
  userId: string;
  tier: string;
  cycle: string | null;
  validFrom: Date;
  validUntil: Date | null;
  source: EntitlementSource;
  reference?: string | null;
}, executor?: DbExecutor): Promise<string> {
  if (!executor) return db.transaction((tx) => openEntitlementWindow(input, tx));
  await lockBillingUser(executor, input.userId);
  // A manual Creem resend gets a new event id but keeps the same transaction
  // reference. Reuse the window that payment already created instead of
  // appending a second, overlapping entitlement.
  if (input.reference) {
    const [samePayment] = await executor
      .select()
      .from(entitlementSegments)
      .where(
        and(
          eq(entitlementSegments.userId, input.userId),
          eq(entitlementSegments.reference, input.reference),
          eq(entitlementSegments.source, input.source),
        ),
      )
      .limit(1);
    if (samePayment) {
      // A payment reference buys one immutable term. In particular, a resend
      // must never extend a window that a refund already truncated.
      return samePayment.id;
    }
  }

  const open = await executor
    .select({ id: entitlementSegments.id, tier: entitlementSegments.tier, cycle: entitlementSegments.cycle })
    .from(entitlementSegments)
    .where(
      and(
        eq(entitlementSegments.userId, input.userId),
        lte(entitlementSegments.validFrom, input.validFrom),
        // Every window that is still in force at this moment is closed here,
        // including one that already carries an end date. Two overlapping
        // paid tiers would let an old tier resurface when the newer window
        // ends. A window that already ended is left alone: the history is
        // append-only and is never rewritten.
        or(
          isNull(entitlementSegments.validUntil),
          gt(entitlementSegments.validUntil, input.validFrom),
        ),
      ),
    );
  for (const row of open) {
    // A trial window and a paid window never overlap: the paid one wins and
    // the trial is retired at the moment the payment landed.
    await executor
      .update(entitlementSegments)
      .set({ validUntil: input.validFrom })
      .where(eq(entitlementSegments.id, row.id));
  }
  const [inserted] = await executor
    .insert(entitlementSegments)
    .values({
      userId: input.userId,
      tier: input.tier,
      cycle: input.cycle,
      validFrom: input.validFrom,
      validUntil: input.validUntil,
      source: input.source,
      reference: input.reference ?? null,
    })
    .returning({ id: entitlementSegments.id });
  return inserted.id;
}

/**
 * Closes the windows that are in force at `at`.
 *
 * A window is in force when it has started and has not ended yet. Windows
 * that ended earlier are left alone so the record of what was granted stays
 * readable. `reference` narrows the operation to the window that one
 * specific payment bought.
 */
export async function closeEntitlementWindow(
  userId: string,
  at: Date,
  options: { reference?: string | null } = {},
  executor?: DbExecutor,
): Promise<number> {
  if (!executor) return db.transaction((tx) => closeEntitlementWindow(userId, at, options, tx));
  await lockBillingUser(executor, userId);
  const rows = await executor
    .select({ id: entitlementSegments.id })
    .from(entitlementSegments)
    .where(
      and(
        eq(entitlementSegments.userId, userId),
        lte(entitlementSegments.validFrom, at),
        or(
          isNull(entitlementSegments.validUntil),
          gt(entitlementSegments.validUntil, at),
        ),
        ...(options.reference === undefined
          ? []
          : options.reference === null
            ? [isNull(entitlementSegments.reference)]
            : [eq(entitlementSegments.reference, options.reference)]),
      ),
    );
  for (const row of rows) {
    await executor
      .update(entitlementSegments)
      .set({ validUntil: at })
      .where(eq(entitlementSegments.id, row.id));
  }
  return rows.length;
}

/**
 * Shortens the open window without creating a new one. Used when a paid
 * entitlement is refunded: the customer keeps what they paid for up to the
 * refund, and nothing after it.
 */
export async function truncateEntitlementWindow(
  userId: string,
  at: Date,
  options: { reference?: string | null } = {},
  executor?: DbExecutor,
): Promise<number> {
  return closeEntitlementWindow(userId, at, options, executor);
}

/**
 * The administrator role is checked before anything else. An administrator's
 * entitlements never come from a segment, so a provider event, a stale sync
 * or a malformed segment can never downgrade or promote that account.
 */
export async function resolveEntitlementTier(
  userId: string,
  now = new Date(),
): Promise<EntitlementTierResult> {
  const [owner] = await db
    .select({ role: users.role })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (owner && isProtectedAdminPlan(owner.role)) {
    return { tier: TIERS.scale, segment: null, protectedAdmin: true };
  }
  const windows = await listEntitlementWindows(userId);
  const active = pickActiveSegment(windows, now);
  // Paid and contract windows always win over an operator grant.
  if (active && active.source !== "trial") {
    return { tier: tierFromSegment(active), segment: active, protectedAdmin: false };
  }
  const grant = await activeAdminPlanGrant(userId, now);
  if (grant) {
    const tier = TIERS[grant.tier as PaidTierId] ?? READ_ONLY_TIER;
    return { tier, segment: null, protectedAdmin: false };
  }
  if (active) return { tier: tierFromSegment(active), segment: active, protectedAdmin: false };
  return { tier: READ_ONLY_TIER, segment: null, protectedAdmin: false };
}

/** True when a window covers `at` for this user. */
export async function hasPaidCoverage(
  userId: string,
  at: Date,
): Promise<boolean> {
  const windows = await listEntitlementWindows(userId);
  return windows.some(
    (w) =>
      w.source !== "trial" &&
      w.validFrom.getTime() <= at.getTime() &&
      (!w.validUntil || w.validUntil.getTime() > at.getTime()),
  );
}

/** Windows that are still open, ordered by start. */
export async function openWindows(userId: string): Promise<EntitlementWindow[]> {
  const windows = await listEntitlementWindows(userId);
  return windows.filter((w) => !w.validUntil || w.validUntil.getTime() > Date.now());
}



