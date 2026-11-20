import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { orgs, stripeConnections } from "@/db/schema";
import { selectRetainedResources } from "./retained-resources";
import type { DbExecutor } from "@/db/executor";

const PLAN_CONNECTION_LOCK = "plan_stripe_connection_limit";

/**
 * Keep historical Stripe data readable after a downgrade, but lock sending on
 * connections beyond the effective plan. Upgrades clear only the plan lock and
 * preserve unrelated provider or sync locks.
 */
export async function enforceTierStripeConnections(
  ownerUserId: string,
  maxConnections: number,
  executor: DbExecutor = db,
): Promise<number> {
  const [org] = await executor
    .select({ id: orgs.id })
    .from(orgs)
    .where(eq(orgs.ownerUserId, ownerUserId))
    .limit(1);
  if (!org) return 0;

  const connections = await executor
    .select({
      id: stripeConnections.id,
      createdAt: stripeConnections.createdAt,
      sendLockedReason: stripeConnections.sendLockedReason,
    })
    .from(stripeConnections)
    .where(and(
      eq(stripeConnections.orgId, org.id),
      eq(stripeConnections.status, "active"),
      isNotNull(stripeConnections.stripeAccountId),
    ));
  const allowed = new Set(
    (await selectRetainedResources(connections, maxConnections, org.id, "stripe_connection", executor)).map((connection) => connection.id),
  );

  let changed = 0;
  for (const connection of connections) {
    const shouldLock = !allowed.has(connection.id);
    if (shouldLock && !connection.sendLockedReason) {
      await executor.update(stripeConnections)
        .set({ sendLockedReason: PLAN_CONNECTION_LOCK })
        .where(eq(stripeConnections.id, connection.id));
      changed++;
    } else if (!shouldLock && connection.sendLockedReason === PLAN_CONNECTION_LOCK) {
      await executor.update(stripeConnections)
        .set({ sendLockedReason: null })
        .where(eq(stripeConnections.id, connection.id));
      changed++;
    }
  }
  return changed;
}
