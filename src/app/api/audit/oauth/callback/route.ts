import { NextRequest, NextResponse } from "next/server";
import { exchangeCode } from "@/lib/stripe/live";
import { db } from "@/db";
import { users, orgs, stripeConnections } from "@/db/schema";
import { encrypt } from "@/lib/crypto";
import { runHealthCheck } from "@/lib/audit";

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
  try {
    const { accountId, accessToken, scope } = await exchangeCode(code);
    const [ghost] = await db.insert(users).values({ email: `audit-${Date.now()}-${Math.floor(Math.random() * 1e6)}@anonymous.local`, name: "Health check visitor" }).returning({ id: users.id });
    const [org] = await db.insert(orgs).values({ ownerUserId: ghost!.id, name: "Health check", brandName: "Your business", replyToEmail: "audit@anonymous.local" }).returning({ id: orgs.id });
    const [conn] = await db.insert(stripeConnections).values({ orgId: org!.id, status: "active", stripeAccountId: accountId, accessTokenEncrypted: encrypt(accessToken), scope: scope || "read_only" }).returning({ id: stripeConnections.id });
    // Sync open invoices first, otherwise the health report computes over an empty dataset.
    const { liveProvider } = await import("@/lib/stripe/live");
    await liveProvider.reconcile(conn!.id);
    const token = await runHealthCheck(org!.id);
    const res = NextResponse.redirect(new URL(`/audit/report/${token}`, req.url));
    res.cookies.delete("audit_oauth_state");
    return res;
  } catch {
    return NextResponse.redirect(new URL("/audit?error=oauth_failed", req.url));
  }
}
