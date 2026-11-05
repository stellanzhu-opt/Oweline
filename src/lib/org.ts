import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { orgs, stripeConnections, dunningEvents, dunningRules, invoices } from "@/db/schema";
import { getCurrentUser } from "@/lib/security/authz";
import { primaryConnection } from "@/lib/stripe/account";

/**
 * Session-scoped org resolution (multi-tenant correct): every dashboard page
 * and server action resolves the org through the signed-in user, never via
 * "first row" selection.
 */
export async function getSessionOrg() {
  const current = await getCurrentUser();
  if (!current?.user?.id) return null;
  const [org] = await db.select().from(orgs).where(eq(orgs.ownerUserId, current.user.id)).limit(1);
  if (!org) return null;
  const conns = await db
    .select()
    .from(stripeConnections)
    .where(eq(stripeConnections.orgId, org.id))
    .orderBy(stripeConnections.createdAt);
  // `conn` stays for the many single-connection call sites; `conns` is the
  // authoritative list for the multi-account UI and limits.
  return { org, conn: primaryConnection(conns), conns };
}

export async function requireOrg() {
  const r = await getSessionOrg();
  if (!r) redirect("/login");
  return r;
}

/** All Stripe connection ids owned by an org (page query scoping helper). */
export async function getOrgConnectionIds(orgId: string): Promise<string[]> {
  const rows = await db
    .select({ id: stripeConnections.id })
    .from(stripeConnections)
    .where(eq(stripeConnections.orgId, orgId));
  return rows.map((r) => r.id);
}

/** Ownership guard (anti-IDOR): does this dunning event belong to the org, via its rule? */
export async function isEventOwnedByOrg(eventId: string, orgId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: dunningEvents.id })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .where(and(eq(dunningEvents.id, eventId), eq(dunningRules.orgId, orgId)))
    .limit(1);
  return !!row;
}

/** Ownership guard (anti-IDOR): does this invoice belong to the org, via its connection? */
export async function isInvoiceOwnedByOrg(invoiceId: string, orgId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: invoices.id })
    .from(invoices)
    .innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
    .where(and(eq(invoices.id, invoiceId), eq(stripeConnections.orgId, orgId)))
    .limit(1);
  return !!row;
}
