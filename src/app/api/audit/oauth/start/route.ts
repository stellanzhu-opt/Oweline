import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { startOAuthUrl } from "@/lib/stripe/live";
import { getStripeMode } from "@/lib/stripe/provider";
import { getRequestIdentity } from "@/lib/security/request";
import { consumeRateLimit, RATE_LIMITS } from "@/lib/security/rate-limit";

/** Anonymous read-only Connect OAuth for the free health check (no signup). */
export async function GET(req: NextRequest) {
  if (getStripeMode() !== "live" || !process.env.STRIPE_CLIENT_ID) {
    return NextResponse.redirect(new URL("/audit?error=oauth_unavailable", req.url));
  }
  const identity = await getRequestIdentity();
  const limited = await consumeRateLimit("audit:oauth:ip", identity.ip, RATE_LIMITS.auditIp, { failClosed: true });
  if (!limited.allowed) return NextResponse.redirect(new URL("/audit?error=rate_limited", req.url));
  const state = crypto.randomBytes(16).toString("hex");
  const res = NextResponse.redirect(startOAuthUrl(state, "/api/audit/oauth/callback"));
  res.cookies.set("audit_oauth_state", state, {
    httpOnly: true,
    maxAge: 600,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
  return res;
}
