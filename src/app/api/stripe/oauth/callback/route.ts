import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { getStripeMode } from "@/lib/stripe/provider";
import { exchangeCode } from "@/lib/stripe/live";
import { db } from "@/db";
import { stripeConnections, orgs } from "@/db/schema";
import { eq } from "drizzle-orm";
import { encrypt } from "@/lib/crypto";

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const expected = req.cookies.get("stripe_oauth_state")?.value;
  if (!code || !state || state !== expected) {
    return NextResponse.redirect(new URL("/dashboard/settings?error=oauth_state", req.url));
  }
  const { accountId, accessToken, scope } = await exchangeCode(code);
  const [org] = await db.select().from(orgs).where(eq(orgs.ownerUserId, session.user!.id!)).limit(1);
  if (org) {
    // Upsert: signup orgs get a disconnected row at registration, but never
    // silently update 0 rows if it is missing.
    const values = { status: "active", stripeAccountId: accountId, accessTokenEncrypted: encrypt(accessToken), scope };
    const [existing] = await db.select({ id: stripeConnections.id }).from(stripeConnections).where(eq(stripeConnections.orgId, org.id)).limit(1);
    if (existing) {
      await db.update(stripeConnections).set(values).where(eq(stripeConnections.id, existing.id));
    } else {
      await db.insert(stripeConnections).values({ orgId: org.id, ...values });
    }
  }
  return NextResponse.redirect(new URL("/dashboard/settings?connected=1", req.url));
}
