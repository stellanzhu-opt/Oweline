import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, hasRecentStepUp } from "@/lib/security/authz";
import { completeGmailOAuth } from "@/lib/email/gmail-service";

export async function GET(req: NextRequest) {
  const current = await getCurrentUser();
  if (!current) return NextResponse.redirect(new URL("/login", req.url));
  if (!hasRecentStepUp(current)) {
    return NextResponse.redirect(new URL("/dashboard/settings/security?stepup=1", req.url));
  }
  const url = new URL(req.url);
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  if (!state || !code) {
    return NextResponse.redirect(new URL("/dashboard/settings/email?error=gmail_oauth_failed", req.url));
  }
  const result = await completeGmailOAuth({
    state,
    code,
    current: {
      user: {
        id: current.user.id,
        emailNormalized: current.user.emailNormalized,
        sessionVersion: current.user.sessionVersion,
      },
      session: { id: current.session.id },
    },
  });
  if (!result.ok) {
    return NextResponse.redirect(
      new URL(`/dashboard/settings/email?error=gmail_${result.reason}`, req.url),
    );
  }
  return NextResponse.redirect(new URL("/dashboard/settings/email?gmail=connected", req.url));
}
