import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { stripeConnections } from "@/db/schema";
import { recordReceivablesEvent } from "@/lib/receivables-telemetry";

type ConnectionSnapshot = Pick<typeof stripeConnections.$inferSelect,
  "id" | "orgId" | "stripeAccountId" | "scope" | "accessTokenEncrypted" | "webhookSecretEncrypted">;

export function activeConnectionSnapshot(connection: ConnectionSnapshot) {
  return and(
    eq(stripeConnections.id, connection.id),
    eq(stripeConnections.orgId, connection.orgId),
    eq(stripeConnections.status, "active"),
    sql`${stripeConnections.stripeAccountId} is not distinct from ${connection.stripeAccountId}`,
    sql`${stripeConnections.scope} is not distinct from ${connection.scope}`,
    sql`${stripeConnections.accessTokenEncrypted} is not distinct from ${connection.accessTokenEncrypted}`,
    sql`${stripeConnections.webhookSecretEncrypted} is not distinct from ${connection.webhookSecretEncrypted}`,
  );
}

export async function recordReconcileOutcome(
  connection: ConnectionSnapshot,
  outcome: "success" | "failure" | "partial" | "permission_limited",
  startedAt: Date,
  details?: Record<string, unknown>,
) {
  const failure = outcome === "failure";
  const success = outcome === "success";
  const updated = await db.update(stripeConnections).set({
    syncStatus: success ? "complete" : failure ? "failed" : outcome,
    syncDetails: details ?? null,
    syncAttemptedAt: startedAt,
    lastSyncAt: success ? new Date() : undefined,
    syncFailures: failure ? sql`${stripeConnections.syncFailures} + 1` : success ? 0 : undefined,
    sendLockedReason: failure
      ? sql`case when ${stripeConnections.sendLockedReason} is null and ${stripeConnections.syncFailures} >= 2
          then 'reconciliation_failed' else ${stripeConnections.sendLockedReason} end`
      : success ? sql`case when ${stripeConnections.sendLockedReason} = 'reconciliation_failed'
          then null else ${stripeConnections.sendLockedReason} end` : undefined,
  }).where(and(
    activeConnectionSnapshot(connection),
    or(isNull(stripeConnections.syncAttemptedAt), lte(stripeConnections.syncAttemptedAt, startedAt)),
  )).returning({ id: stripeConnections.id });
  if (success && updated.length > 0) {
    await recordReceivablesEvent({ event: "initial_sync_completed", orgId: connection.orgId, dedupeKey: "first" });
  }
}

type StripeSyncState = "disconnected" | "missing_account" | "failed"
  | "partial" | "permission_limited" | "awaiting" | "complete" | "empty";

export function stripeSyncState(
  connection: Pick<typeof stripeConnections.$inferSelect, "status" | "stripeAccountId" | "lastSyncAt" | "syncStatus" | "syncDetails">,
  invoiceCount: number,
): StripeSyncState {
  if (connection.status !== "active") return "disconnected";
  if (!connection.stripeAccountId) return "missing_account";
  if (connection.syncStatus === "failed" || connection.syncStatus === "partial" || connection.syncStatus === "permission_limited") {
    return connection.syncStatus;
  }
  if (!connection.lastSyncAt) return "awaiting";
  const syncedInvoices = connection.syncDetails?.syncedInvoices;
  return (typeof syncedInvoices === "number" ? syncedInvoices : invoiceCount) > 0 ? "complete" : "empty";
}
