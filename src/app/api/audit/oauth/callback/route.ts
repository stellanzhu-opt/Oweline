import { NextRequest, NextResponse } from "next/server";
import { exchangeCode } from "@/lib/stripe/live";
import { db } from "@/db";
import { users, orgs, stripeConnections, customers, invoices, paymentFailures } from "@/db/schema";
import { eq } from "drizzle-orm";
import { encrypt } from "@/lib/crypto";
import { computeHealthSummary, createAuditReportFromSummary } from "@/lib/audit";

/**
 * Anonymous health check callback: no signup required. Creates a throwaway
 * org bound to the visitor's read-only Stripe grant, computes the real report,
 * and redirects to the shareable token report page.
 */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expected = req.cookies.get("audit_oauth_state")?.value;
  if (!code || !state || state !== expected) {
    return NextResponse.redirect(new URL("/audit?error=oauth_state", req.url));
  }
  let ghostUserId: string | undefined;
  let orgId: string | undefined;
  let connectionId: string | undefined;
  try {
    const { accountId, accessToken, scope } = await exchangeCode(code);
    const anonymousEmail = `audit-${Date.now()}-${Math.floor(Math.random() * 1e6)}@anonymous.local`;
    const [ghost] = await db.insert(users).values({
      email: anonymousEmail,
      emailNormalized: anonymousEmail,
      name: "Health check visitor",
    }).returning({ id: users.id });
    ghostUserId = ghost!.id;
    const [org] = await db.insert(orgs).values({ ownerUserId: ghost!.id, name: "Health check", brandName: "Your business", replyToEmail: "audit@anonymous.local" }).returning({ id: orgs.id });
    orgId = org!.id;
    const [conn] = await db.insert(stripeConnections).values({ orgId: org!.id, status: "active", stripeAccountId: accountId, accessTokenEncrypted: encrypt(accessToken), scope: scope || "read_only" }).returning({ id: stripeConnections.id });
    connectionId = conn!.id;
    // Sync open invoices first, otherwise the health report computes over an empty dataset.
    const { liveProvider } = await import("@/lib/stripe/live");
    await liveProvider.reconcile(conn!.id);
    const summary = await computeHealthSummary(org!.id);
    const token = await createAuditReportFromSummary(summary);
    const res = NextResponse.redirect(new URL(`/audit/report/${token}`, req.url));
    res.cookies.delete("audit_oauth_state");
    return res;
  } catch {
    const response = NextResponse.redirect(new URL("/audit?error=oauth_failed", req.url));
    response.cookies.delete("audit_oauth_state");
    return response;
  } finally {
    // The Connect grant is needed only long enough to compute a read-only
    // snapshot. Do not leave a permanent ghost account or tenant behind.
    if (connectionId) {
      await db.delete(paymentFailures).where(eq(paymentFailures.connectionId, connectionId));
      await db.delete(invoices).where(eq(invoices.connectionId, connectionId));
      await db.delete(customers).where(eq(customers.connectionId, connectionId));
      await db.delete(stripeConnections).where(eq(stripeConnections.id, connectionId));
    }
    if (orgId) await db.delete(orgs).where(eq(orgs.id, orgId));
    if (ghostUserId) await db.delete(users).where(eq(users.id, ghostUserId));
  }
}
