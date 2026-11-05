import { NextRequest, NextResponse } from "next/server";
import { db, getReadyDb } from "@/db";
import { orgs, stripeConnections } from "@/db/schema";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { getProviderForConnection } from "@/lib/stripe/provider";
import { isUsableActiveConnection } from "@/lib/stripe/account";
import { isCronAuthorized, isProductionLikeRuntime } from "@/lib/cron-auth";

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
  const results: {
    orgId: string;
    connectionId: string;
    mode?: string;
    synced?: number;
    error?: string;
  }[] = [];
  const allOrgs = await db.select().from(orgs);
  for (const org of allOrgs) {
    const connections = await db
      .select()
      .from(stripeConnections)
      .where(and(
        eq(stripeConnections.orgId, org.id),
        eq(stripeConnections.status, "active"),
        isNotNull(stripeConnections.stripeAccountId),
      ));
    for (const conn of connections) {
      if (!isUsableActiveConnection(conn)) continue;
      try {
        const provider = await getProviderForConnection(conn);
        const r = await provider.reconcile(conn.id);
        await db.update(stripeConnections).set({
          syncFailures: 0,
          sendLockedReason: null,
        }).where(eq(stripeConnections.id, conn.id));
        results.push({
          orgId: org.id,
          connectionId: conn.id,
          mode: provider.mode,
          synced: r.synced,
        });
      } catch {
        await db.update(stripeConnections).set({
          syncFailures: sql`${stripeConnections.syncFailures} + 1`,
          sendLockedReason: conn.syncFailures + 1 >= 3
            ? "reconciliation_failed"
            : conn.sendLockedReason,
        }).where(eq(stripeConnections.id, conn.id));
        results.push({
          orgId: org.id,
          connectionId: conn.id,
          error: "reconcile_failed",
        });
      }
    }
  }
  return NextResponse.json({ ok: true, mode: "per_connection", results });
}
