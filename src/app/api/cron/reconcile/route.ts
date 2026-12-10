import { NextRequest, NextResponse } from "next/server";
import { db, getReadyDb } from "@/db";
import { orgs, stripeConnections } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { getProviderForConnection } from "@/lib/stripe/provider";
import { isUsableActiveConnection } from "@/lib/stripe/account";
import { drainStripeMerchantEvents } from "@/lib/stripe/merchant-events";
import { isCronAuthorized, isProductionLikeRuntime } from "@/lib/cron-auth";
import { runDuePromiseChecks } from "@/lib/receivables/cases";
import { advancePaymentLedgerBackfill } from "@/lib/stripe/payment-ledger-backfill";

/**
 * Daily reconciliation. Production/live requires a valid CRON_SECRET.
 * Vercel Cron invokes GET; POST stays available for manual/CI triggers.
 */
export async function GET(req: NextRequest) {
  return runCron(req);
}

export async function POST(req: NextRequest) {
  return runCron(req);
}

async function runCron(req: NextRequest) {
  if (!isCronAuthorized(
    req.headers.get("authorization"),
    process.env.CRON_SECRET,
    isProductionLikeRuntime(),
  )) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  await getReadyDb();
  const stripeEvents = await drainStripeMerchantEvents();
  const ledgerBackfill: NonNullable<Awaited<ReturnType<typeof advancePaymentLedgerBackfill>>>[] = [];
  const results: {
    orgId: string;
    connectionId: string;
    mode?: string;
    synced?: number;
    error?: string;
    status?: string;
    details?: Record<string, unknown>;
  }[] = [];
  const allOrgs = await db.select({ id: orgs.id }).from(orgs);
  for (const org of allOrgs) {
    const connections = await db
      .select()
      .from(stripeConnections)
      .where(and(
        eq(stripeConnections.orgId, org.id),
        eq(stripeConnections.status, "active"),
      ));
    for (const conn of connections) {
      if (!isUsableActiveConnection(conn)) {
        results.push({ orgId: org.id, connectionId: conn.id, status: "missing_account", error: "account_id_missing" });
        continue;
      }
      try {
        const provider = await getProviderForConnection(conn);
        const r = await provider.reconcile(conn.id);
        results.push({
          orgId: org.id,
          connectionId: conn.id,
          mode: provider.mode,
          synced: r.synced,
          status: r.syncStatus ?? "complete",
          details: r.syncDetails,
        });
      } catch {
        results.push({
          orgId: org.id,
          connectionId: conn.id,
          error: "reconcile_failed",
        });
      }
    }
  }
  const promises = await runDuePromiseChecks();
  const ledgerDeadline = Date.now() + 20_000;
  for (const result of results) {
    if (Date.now() >= ledgerDeadline) break;
    if (result.mode !== "live") continue;
    const [connection] = await db.select().from(stripeConnections).where(and(
      eq(stripeConnections.id, result.connectionId), eq(stripeConnections.orgId, result.orgId),
      eq(stripeConnections.status, "active"),
    )).limit(1);
    if (!connection) continue;
    const scan = await advancePaymentLedgerBackfill(connection, ledgerDeadline);
    if (scan) ledgerBackfill.push(scan);
  }
  return NextResponse.json({ ok: true, mode: "per_connection", stripeEvents, promises, ledgerBackfill, results });
}
