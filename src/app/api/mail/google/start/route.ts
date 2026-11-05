import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { orgs } from "@/db/schema";
import { getCurrentUser, hasRecentStepUp } from "@/lib/security/authz";
import { startGmailOAuth } from "@/lib/email/gmail-service";

export async function GET(req: NextRequest) {
  const current = await getCurrentUser();
  if (!current) return NextResponse.redirect(new URL("/login", req.url));
  if (!current.user.emailVerifiedAt) {
    return NextResponse.redirect(new URL("/verify-email?required=1", req.url));
  }
  if (!hasRecentStepUp(current)) {
    return NextResponse.redirect(new URL("/dashboard/settings/security?stepup=1", req.url));
  }
  const [org] = await db.select({ id: orgs.id }).from(orgs)
    .where(eq(orgs.ownerUserId, current.user.id))
    .limit(1);
  if (!org) {
    return NextResponse.redirect(new URL("/dashboard/settings/email?error=gmail_no_org", req.url));
  }
  const result = await startGmailOAuth({
    orgId: org.id,
    userId: current.user.id,
    email: current.user.emailNormalized,
    sessionId: current.session.id,
    sessionVersion: current.user.sessionVersion,
  });
  if (!result.ok) {
    return NextResponse.redirect(
      new URL(`/dashboard/settings/email?error=gmail_${result.reason}`, req.url),
    );
  }
  return NextResponse.redirect(result.url);
}
