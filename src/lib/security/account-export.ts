import type { stripeConnections } from "@/db/schema";

/** Explicit metadata allowlist: new credential columns must never enter exports. */
export function exportStripeConnection(connection: typeof stripeConnections.$inferSelect) {
  return {
    id: connection.id,
    orgId: connection.orgId,
    label: connection.label,
    stripeAccountId: connection.stripeAccountId,
    scope: connection.scope,
    status: connection.status,
    lastSyncAt: connection.lastSyncAt,
    syncFailures: connection.syncFailures,
    sendLockedReason: connection.sendLockedReason,
    createdAt: connection.createdAt,
  };
}
