import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { startOAuthUrl } from "@/lib/stripe/live";
import { getStripeMode } from "@/lib/stripe/provider";

/** Anonymous read-only Connect OAuth for the free health check (no signup). */
export async function GET(req: NextRequest) {
  if (getStripeMode() !== "live" || !process.env.STRIPE_CLIENT_ID) {
    return NextResponse.redirect(new URL("/audit?error=oauth_unavailable", req.url));
  }
  const state = crypto.randomBytes(16).toString("hex");
  const res = NextResponse.redirect(startOAuthUrl(state).replace(
    (process.env.NEXT_PUBLIC_APP_URL ?? "") + "/api/stripe/oauth/callback",
    (process.env.NEXT_PUBLIC_APP_URL ?? "") + "/api/audit/oauth/callback",
  ));
  res.cookies.set("audit_oauth_state", state, { httpOnly: true, maxAge: 600, path: "/" });
  return res;
}
