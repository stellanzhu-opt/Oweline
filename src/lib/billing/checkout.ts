import crypto from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { checkoutSessions, orgs, plansBilling, users } from "@/db/schema";
import { getAppUrl } from "@/lib/app-url";
import { isCycle, isTier, type Cycle, type Tier } from "@/lib/billing/catalog";
import { createCreemCheckout, productIdFor, verifyCreemProduct } from "@/lib/billing/creem";
import { isProtectedAdminPlan } from "@/lib/plans/access-policy";
import { checkoutAllowedForUser, CHECKOUT_DISABLED } from "@/lib/ops-switches";

export type { Cycle, Tier };

const checkoutLocks = new Map<string, Promise<void>>();

async function withCheckoutLock<T>(key: string, task: () => Promise<T>): Promise<T> {
  while (checkoutLocks.has(key)) await checkoutLocks.get(key);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  checkoutLocks.set(key, gate);
  try {
    return await task();
  } finally {
    checkoutLocks.delete(key);
    release();
  }
}

export type CheckoutResult =
  | { kind: "redirect"; url: string }
  | { kind: "missing_price" }
  | { kind: "failed" }
  | { kind: "portal" }
  | { kind: "in_progress"; sessionId: string }
  | { kind: "product_mismatch"; detail: string }
  | { kind: "admin_plan_protected" }
  | { kind: typeof CHECKOUT_DISABLED };

/**
 * Starts a Creem-hosted checkout.
 *
 * Isolation rules enforced here:
 * - `tier` and `cycle` are the only client-controlled inputs, and both must be
 *   members of the server-side catalog enums.
 * - The product id is resolved from environment configuration, never from the
 *   request, and is verified against the catalog price before any ledger row.
 * - An organization with a live subscription can never open a second checkout.
 */
export async function startSelfServeCheckout(input: {
  userId: string;
  orgId: string;
  tier: Tier;
  cycle: Cycle;
}): Promise<CheckoutResult> {
  if (!isTier(input.tier) || !isCycle(input.cycle)) return { kind: "failed" };

  return withCheckoutLock(input.orgId, async () => {
    const [owner] = await db
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, input.userId))
      .limit(1);
    if (!owner || isProtectedAdminPlan(owner.role)) return { kind: "admin_plan_protected" };
    if (!checkoutAllowedForUser({ id: input.userId, role: owner.role })) {
      return { kind: CHECKOUT_DISABLED };
    }

    const productId = productIdFor(input.tier, input.cycle);
    if (!productId) return { kind: "missing_price" };

    const [org] = await db
      .select({ id: orgs.id })
      .from(orgs)
      .where(and(eq(orgs.id, input.orgId), eq(orgs.ownerUserId, input.userId)))
      .limit(1);
    if (!org) return { kind: "failed" };

    const [existing] = await db
      .select()
      .from(plansBilling)
      .where(eq(plansBilling.userId, input.userId))
      .limit(1);

    // A live subscription must be changed through the upgrade endpoint, never
    // re-purchased. This closes the "two subscriptions" escalation path.
    // The one exception is a scheduled change that already reached its end
    // date: the old term is over, so the customer buys the new plan again.
    const scheduledEnded = Boolean(
      existing?.cancelAtPeriodEnd
      && existing.currentPeriodEnd
      && existing.currentPeriodEnd.getTime() <= Date.now(),
    );
    if (
      existing?.stripeSubscriptionId
      && !scheduledEnded
      && ["active", "trialing", "past_due"].includes(existing.status ?? "")
    ) {
      return { kind: "portal" };
    }

    const [openAttempt] = await db
      .select({
        id: checkoutSessions.id,
        sessionId: checkoutSessions.sessionId,
        expiresAt: checkoutSessions.expiresAt,
        createdAt: checkoutSessions.createdAt,
      })
      .from(checkoutSessions)
      .where(and(
        eq(checkoutSessions.orgId, input.orgId),
        eq(checkoutSessions.userId, input.userId),
        inArray(checkoutSessions.status, ["reserved", "open"]),
      ))
      .limit(1);
    if (openAttempt) {
      const expiresAt = openAttempt.expiresAt?.getTime() ?? openAttempt.createdAt.getTime() + 30 * 60_000;
      if (expiresAt > Date.now()) {
        return { kind: "in_progress", sessionId: openAttempt.sessionId };
      }
      await db.update(checkoutSessions).set({ status: "expired" }).where(eq(checkoutSessions.id, openAttempt.id));
    }

    // Displayed price must equal charged price before we take money.
    const verified = await verifyCreemProduct(input.tier, input.cycle);
    if (!verified.ok) {
      return verified.detail === "missing_product"
        ? { kind: "missing_price" }
        : { kind: "product_mismatch", detail: verified.detail };
    }

    if (!existing) {
      await db.insert(plansBilling).values({
        userId: input.userId,
        plan: "free",
        status: "read_only",
      });
    }

    const [attempt] = await db.insert(checkoutSessions).values({
      sessionId: `reserved_${crypto.randomUUID()}`,
      userId: input.userId,
      orgId: input.orgId,
      tier: input.tier,
      cycle: input.cycle,
      priceId: productId,
      status: "reserved",
    }).onConflictDoNothing().returning({ id: checkoutSessions.id });
    if (!attempt) return { kind: "in_progress", sessionId: "" };

    const created = await createCreemCheckout({
      productId,
      requestId: `cr_${attempt.id}`,
      metadata: {
        userId: input.userId,
        orgId: input.orgId,
        checkoutAttemptId: attempt.id,
        tier: input.tier,
        cycle: input.cycle,
      },
      successUrl: `${getAppUrl()}/dashboard/billing?success=1`,
    });
    if (!created.ok) {
      await db.update(checkoutSessions).set({ status: "failed" }).where(eq(checkoutSessions.id, attempt.id));
      return created.detail === "creem_not_configured"
        ? { kind: "missing_price" }
        : { kind: "failed" };
    }
    await db.update(checkoutSessions).set({
      sessionId: created.data.id,
      status: "open",
      expiresAt: new Date(Date.now() + 60 * 60_000),
    }).where(eq(checkoutSessions.id, attempt.id));
    return { kind: "redirect", url: created.data.checkout_url };
  });
}

export async function getOwnerOrgId(userId: string): Promise<string | null> {
  const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.ownerUserId, userId)).limit(1);
  return org?.id ?? null;
}
