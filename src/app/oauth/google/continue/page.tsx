import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/security/authz";
import { getPendingOAuth } from "@/lib/security/google-oauth";
import { pendingOAuthPath } from "@/lib/security/oauth";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function GoogleOAuthContinuePage() {
  const current = await getCurrentUser();
  if (current) redirect("/dashboard");
  const pending = await getPendingOAuth();
  redirect(pendingOAuthPath(pending));
}
