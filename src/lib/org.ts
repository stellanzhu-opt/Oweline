import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { auth } from "@/auth";
import { orgs, stripeConnections } from "@/db/schema";

/**
 * Session-scoped org resolution (multi-tenant correct): every dashboard page
 * and server action resolves the org through the signed-in user, never via
 * "first row" selection.
 */
export async function getSessionOrg() {
  const session = await auth();
  if (!session?.user?.id) return null;
  const [org] = await db.select().from(orgs).where(eq(orgs.ownerUserId, session.user.id)).limit(1);
  if (!org) return null;
  const [conn] = await db.select().from(stripeConnections).where(eq(stripeConnections.orgId, org.id)).limit(1);
  return { org, conn: conn ?? null };
}

export async function requireOrg() {
  const r = await getSessionOrg();
  if (!r) redirect("/login");
  return r;
}