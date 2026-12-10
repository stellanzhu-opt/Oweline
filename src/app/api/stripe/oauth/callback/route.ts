import { NextRequest, NextResponse } from "next/server";
import { getStripeMode } from "@/lib/stripe/provider";
import { exchangeCode } from "@/lib/stripe/live";
import { db } from "@/db";
import { stripeConnections, orgs, trialLedger } from "@/db/schema";
import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import { encrypt } from "@/lib/crypto";
import { getProviderForConnection } from "@/lib/stripe/provider";
import { runHealthCheck } from "@/lib/audit";
import { getCurrentUser } from "@/lib/security/authz";
import { recordSecurityEvent } from "@/lib/security/events";
import { getOrgTier } from "@/lib/plans/plan";
import { canAddStripeConnection } from "@/lib/plans/access-policy";
import { recordReceivablesEvent } from "@/lib/receivables-telemetry";
import { workbenchEnabled } from "@/lib/receivables/rollout";

function redirectAndClear(url: string, req: NextRequest) {
  const response = NextResponse.redirect(new URL(url, req.url));
  response.cookies.delete("stripe_oauth_state");
  return response;
}

export async function GET(req: NextRequest) {
  const current = await getCurrentUser();
  if (!current) return NextResponse.redirect(new URL("/login", req.url));
  if (!current.user.emailVerifiedAt) return NextResponse.redirect(new URL("/verify-email?required=1", req.url));
  if (getStripeMode() !== "live") {
    return redirectAndClear("/dashboard/settings/connections?error=live_only", req);
  }
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expected = req.cookies.get("stripe_oauth_state")?.value;
  if (!code || !state || state !== expected) {
    return redirectAndClear("/dashboard/settings/connections?error=oauth_state", req);
  }
  try {
    const { accountId, accessToken, scope } = await exchangeCode(code);
    const [org] = await db.select().from(orgs).where(eq(orgs.ownerUserId, current.user.id)).limit(1);
    if (!org) return redirectAndClear("/dashboard/settings/connections?error=oauth_failed", req);
    const [otherConnection] = await db
      .select({ id: stripeConnections.id })
      .from(stripeConnections)
      .where(and(
        eq(stripeConnections.stripeAccountId, accountId),
        ne(stripeConnections.orgId, org.id),
      ))
      .limit(1);
    const [accountLedger] = await db
      .select({ userId: trialLedger.userId })
      .from(trialLedger)
      .where(eq(trialLedger.stripeAccountId, accountId))
      .limit(1);
    const [ownLedger] = await db
      .select({ id: trialLedger.id })
      .from(trialLedger)
      .where(eq(trialLedger.userId, current.user.id))
      .limit(1);
    if (otherConnection || (accountLedger && accountLedger.userId !== current.user.id)) {
      await recordSecurityEvent({
        type: "stripe.connected",
        userId: current.user.id,
        orgId: org.id,
        metadata: { rejected: "account_already_linked" },
      });
      return redirectAndClear("/dashboard/settings/connections?error=oauth_account_in_use", req);
    }
    const values = {
      status: "active", stripeAccountId: accountId, accessTokenEncrypted: encrypt(accessToken), scope,
      webhookSecretEncrypted: null, lastSyncAt: null, syncStatus: null, syncDetails: null, syncAttemptedAt: null,
    };
    const { tier } = await getOrgTier(org.id);
    const capacity = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`stripe-connections:${org.id}`}))`);
      const [existing] = await tx
        .select({ id: stripeConnections.id })
        .from(stripeConnections)
        .where(and(
          eq(stripeConnections.orgId, org.id),
          eq(stripeConnections.stripeAccountId, accountId),
        ))
        .limit(1);
      if (existing) {
        await tx.update(stripeConnections).set(values).where(eq(stripeConnections.id, existing.id));
        return { ok: true as const, connectionId: existing.id };
      }
      const [activeCount] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(stripeConnections)
        .where(and(
          eq(stripeConnections.orgId, org.id),
          eq(stripeConnections.status, "active"),
          isNotNull(stripeConnections.stripeAccountId),
        ));
      if (!canAddStripeConnection({
        activeCount: Number(activeCount?.count ?? 0),
        maxConnections: tier.maxStripeConnections,
        existingAccount: false,
      })) {
        return { ok: false as const, reason: "connection_limit" as const };
      }
      const [created] = await tx
        .insert(stripeConnections)
        .values({ orgId: org.id, ...values })
        .returning({ id: stripeConnections.id });
      return { ok: true as const, connectionId: created.id };
    });
    if (!capacity.ok) {
      await recordSecurityEvent({
        type: "stripe.connected",
        userId: current.user.id,
        orgId: org.id,
        metadata: { rejected: "connection_limit", tier: tier.id },
      });
      return redirectAndClear("/dashboard/settings/connections?error=oauth_connection_limit", req);
    }
    const connectionId = capacity.connectionId;
    if (ownLedger) {
      await db.update(trialLedger).set({ stripeAccountId: accountId }).where(eq(trialLedger.id, ownLedger.id));
    } else {
      await db.insert(trialLedger).values({
        userId: current.user.id,
        orgId: org.id,
        emailNormalized: current.user.emailNormalized,
        stripeAccountId: accountId,
      }).onConflictDoNothing();
    }
    await recordSecurityEvent({ type: "stripe.connected", userId: current.user.id, orgId: org.id });
    const [connection] = await db
      .select()
      .from(stripeConnections)
      .where(and(
        eq(stripeConnections.id, connectionId),
        eq(stripeConnections.orgId, org.id),
      ))
      .limit(1);
    if (!connection) return redirectAndClear("/dashboard/settings/connections?error=oauth_failed", req);
    await recordReceivablesEvent({ event: "stripe_connected", orgId: org.id, dedupeKey: "first" });
    const provider = await getProviderForConnection(connection);
    try {
      const result = await provider.reconcile(connectionId);
      if (result.syncStatus === "partial" || result.syncStatus === "permission_limited") {
        return redirectAndClear("/dashboard/settings/connections?connected=1&warning=first_sync_failed", req);
      }
    } catch {
      return redirectAndClear("/dashboard/settings/connections?connected=1&warning=first_sync_failed", req);
    }
    if (workbenchEnabled(org.id)) return redirectAndClear("/dashboard/receivables", req);
    const token = await runHealthCheck(org.id);
    return redirectAndClear(`/audit/report/${token}`, req);
  } catch {
    return redirectAndClear("/dashboard/settings/connections?error=oauth_failed", req);
  }
}
