import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db, getReadyDb } from "@/db";
import { automationAuthorizations, orgs } from "@/db/schema";
import { getCurrentUser } from "@/lib/security/authz";

export const dynamic = "force-dynamic";

/** Exports THIS organization's automation authorization history (tenant-scoped). */
export async function GET() {
  await getReadyDb();
  const current = await getCurrentUser();
  if (!current) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.ownerUserId, current.user.id)).limit(1);
  if (!org) return NextResponse.json({ error: "no_organization" }, { status: 404 });
  const rows = await db
    .select()
    .from(automationAuthorizations)
    .where(eq(automationAuthorizations.orgId, org.id))
    .orderBy(desc(automationAuthorizations.createdAt))
    .limit(500);
  return NextResponse.json({
    orgId: org.id,
    exportedAt: new Date().toISOString(),
    authorizations: rows,
  });
}
