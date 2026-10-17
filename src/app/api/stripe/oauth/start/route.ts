import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { getStripeMode } from "@/lib/stripe/provider";
import { startOAuthUrl } from "@/lib/stripe/live";
import crypto from "node:crypto";

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  const state = crypto.randomUUID();
  const res = NextResponse.redirect(startOAuthUrl(state));
  res.cookies.set("stripe_oauth_state", state, { httpOnly: true, path: "/", maxAge: 600 });
  return res;
}
