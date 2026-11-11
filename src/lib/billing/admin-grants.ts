import { and, desc, eq, gt, lte, lt } from "drizzle-orm";
import { db } from "@/db";
import { adminPlanGrants } from "@/db/schema";

export interface AdminPlanGrant {
  id: string;
  tier: "starter" | "growth";
  startsAt: Date;
  endsAt: Date;
}

/** Grants whose window covers `now`; newest start wins when several overlap. */
export async function activeAdminPlanGrant(
  userId: string,
  now = new Date(),
): Promise<AdminPlanGrant | null> {
  const rows = await db
    .select()
    .from(adminPlanGrants)
    .where(
      and(
        eq(adminPlanGrants.userId, userId),
        lte(adminPlanGrants.startsAt, now),
        gt(adminPlanGrants.endsAt, now),
      ),
    )
    .orderBy(desc(adminPlanGrants.startsAt))
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    tier: row.tier as AdminPlanGrant["tier"],
    startsAt: row.startsAt,
    endsAt: row.endsAt,
  };
}

export async function listAdminPlanGrants(userId: string): Promise<AdminPlanGrant[]> {
  const rows = await db
    .select()
    .from(adminPlanGrants)
    .where(eq(adminPlanGrants.userId, userId))
    .orderBy(desc(adminPlanGrants.startsAt));
  return rows.map((row) => ({
    id: row.id,
    tier: row.tier as AdminPlanGrant["tier"],
    startsAt: row.startsAt,
    endsAt: row.endsAt,
  }));
}

/**
 * Creates a new operator grant and truncates any overlapping grant so there is
 * never more than one active operator grant for the same user at the same time.
 * Existing rows are preserved for audit; only `ends_at` of overlapping rows is
 * rewritten. It never touches plans_billing or entitlement_segments.
 */
export async function grantAdminPlan(input: {
  userId: string;
  tier: "starter" | "growth";
  startsAt: Date;
  endsAt: Date;
  reason?: string | null;
  createdBy: string;
}): Promise<string> {
  return db.transaction(async (tx) => {
    const overlapping = await tx
      .select()
      .from(adminPlanGrants)
      .where(
        and(
          eq(adminPlanGrants.userId, input.userId),
          lt(adminPlanGrants.startsAt, input.endsAt),
          gt(adminPlanGrants.endsAt, input.startsAt),
        ),
      );
    for (const row of overlapping) {
      await tx
        .update(adminPlanGrants)
        .set({ endsAt: input.startsAt })
        .where(eq(adminPlanGrants.id, row.id));
    }
    const [inserted] = await tx
      .insert(adminPlanGrants)
      .values({
        userId: input.userId,
        tier: input.tier,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        reason: input.reason ?? null,
        createdBy: input.createdBy,
      })
      .returning({ id: adminPlanGrants.id });
    return inserted.id;
  });
}

/** Truncates every grant still in force at `at`, preserving the audit trail. */
export async function revokeAdminPlanGrants(
  userId: string,
  at = new Date(),
): Promise<number> {
  const active = await db
    .select()
    .from(adminPlanGrants)
    .where(
      and(
        eq(adminPlanGrants.userId, userId),
        lte(adminPlanGrants.startsAt, at),
        gt(adminPlanGrants.endsAt, at),
      ),
    );
  for (const row of active) {
    await db
      .update(adminPlanGrants)
      .set({ endsAt: at })
      .where(eq(adminPlanGrants.id, row.id));
  }
  return active.length;
}
