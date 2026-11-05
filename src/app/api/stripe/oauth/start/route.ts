import { NextRequest, NextResponse } from "next/server";
import { getStripeMode } from "@/lib/stripe/provider";
import { startOAuthUrl } from "@/lib/stripe/live";
import crypto from "node:crypto";
import { getCurrentUser, hasRecentStepUp } from "@/lib/security/authz";
import { getOwnerOrgId } from "@/lib/billing/checkout";
import { checkOrgAccess } from "@/lib/plans/entitlements";

export async function GET(req: NextRequest) {
  const current = await getCurrentUser();
  if (!current) return NextResponse.redirect(new URL("/login", req.url));
  if (!current.user.emailVerifiedAt) return NextResponse.redirect(new URL("/verify-email?required=1", req.url));
  if (!hasRecentStepUp(current)) {
    return NextResponse.redirect(new URL("/dashboard/settings/security?stepup=1", req.url));
  }
  if (getStripeMode() !== "live") {
    return NextResponse.redirect(new URL("/dashboard/settings/connections?error=live_only", req.url));
  }
  const orgId = await getOwnerOrgId(current.user.id);
  if (!orgId || !(await checkOrgAccess(orgId, "connect")).allowed) {
    return NextResponse.redirect(new URL("/dashboard/billing?error=entitlement", req.url));
  }
  const state = crypto.randomUUID();
  const res = NextResponse.redirect(startOAuthUrl(state));
  res.cookies.set("stripe_oauth_state", state, {
    httpOnly: true,
    path: "/",
    maxAge: 600,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
