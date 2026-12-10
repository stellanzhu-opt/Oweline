import { and, count, eq, gte, inArray, isNull, lt, lte, or } from "drizzle-orm";
import { db } from "@/db";
import { emailOutbox, invoices, paymentFailures, receivableCases, receivableTasks, stripeConnections } from "@/db/schema";

export async function buildReceivablesHealth(orgId: string, now = new Date()) {
  const [tasks, promises, exceptions, sync, deliveries] = await Promise.all([
    db.select({ total: count() }).from(receivableTasks)
      .innerJoin(invoices, eq(invoices.id, receivableTasks.invoiceId))
      .innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
      .where(and(eq(receivableTasks.orgId, orgId), eq(stripeConnections.orgId, orgId),
        eq(invoices.status, "open"), inArray(receivableTasks.status, ["open", "in_progress"]), lte(receivableTasks.dueAt, now))),
    db.select({ total: count() }).from(receivableCases)
      .where(and(eq(receivableCases.orgId, orgId), eq(receivableCases.kind, "promise"), eq(receivableCases.status, "active"))),
    db.selectDistinct({ id: paymentFailures.invoiceId }).from(paymentFailures)
      .innerJoin(invoices, eq(invoices.id, paymentFailures.invoiceId))
      .innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
      .where(and(eq(stripeConnections.orgId, orgId), eq(invoices.status, "open"), isNull(paymentFailures.resolvedAt))),
    db.select({ total: count() }).from(stripeConnections)
      .where(and(eq(stripeConnections.orgId, orgId), eq(stripeConnections.status, "active"),
        or(isNull(stripeConnections.lastSyncAt), lt(stripeConnections.lastSyncAt, new Date(now.getTime() - 36 * 3_600_000)),
          inArray(stripeConnections.syncStatus, ["failed", "partial", "permission_limited"])))),
    db.select({ total: count() }).from(emailOutbox)
      .where(and(eq(emailOutbox.orgId, orgId), inArray(emailOutbox.status, ["failed", "unknown"]),
        gte(emailOutbox.updatedAt, new Date(now.getTime() - 7 * 86_400_000)), lte(emailOutbox.updatedAt, now))),
  ]);
  return { dueTasks: tasks[0].total, promises: promises[0].total, exceptions: exceptions.length,
    syncIssues: sync[0].total, deliveryFailures: deliveries[0].total };
}
