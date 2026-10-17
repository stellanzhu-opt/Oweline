import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { orgs, stripeConnections } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getProvider } from "@/lib/stripe/provider";

/** Daily reconciliation. Protected by CRON_SECRET when set. */
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const provider = await getProvider();
  const results: { orgId: string; synced: number }[] = [];
  const allOrgs = await db.select().from(orgs);
  for (const org of allOrgs) {
    const [conn] = await db.select().from(stripeConnections).where(eq(stripeConnections.orgId, org.id)).limit(1);
    if (!conn || conn.status !== "active") continue;
    const r = await provider.reconcile(conn.id);
    results.push({ orgId: org.id, synced: r.synced });
  }
  return NextResponse.json({ ok: true, mode: provider.mode, results });
}
