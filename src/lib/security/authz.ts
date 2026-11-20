import { notFound, redirect } from "next/navigation";
import { hasAcceptedLegalSet } from "@/lib/legal/version";
import { auth } from "@/auth";
import { validateUserSession } from "./session-store";
import { hasRecentStepUp } from "./step-up";

export { hasRecentStepUp } from "./step-up";

export async function getCurrentUser() {
  const session = await auth();
  const user = session?.user as { id?: string; sid?: string; sv?: number } | undefined;
  if (!user?.id || !user.sid || typeof user.sv !== "number") return null;
  const row = await validateUserSession({
    userId: user.id,
    sessionId: user.sid,
    sessionVersion: user.sv,
  });
  return row;
}

export async function requireCurrentUser() {
  const row = await getCurrentUser();
  if (!row) redirect("/login");
  return row;
}

export async function requireVerifiedUser() {
  const row = await requireCurrentUser();
  if (!row.user.emailVerifiedAt) redirect("/verify-email?required=1");
  return row;
}

export async function requireRecentStepUp() {
  const current = await requireVerifiedUser();
  if (!hasRecentStepUp(current)) redirect("/dashboard/settings/security?stepup=1");
  return current;
}

/**
 * Guard chain: session -> verified email -> current legal set accepted.
 * Redirects to /legal/accept when the required acceptance record is missing.
 * Exempt paths (legal pages, signout, data export, account deletion) never call this.
 */
export async function requireLegalAcceptance() {
  const current = await requireVerifiedUser();
  if (!(await hasAcceptedLegalSet(current.user.id!))) redirect("/legal/accept");
  return current;
}

/** Admin-panel guard: full guard chain, then role check. Non-admins get a 404. */
export async function requireAdmin() {
  const current = await requireLegalAcceptance();
  if (current.user.role !== "admin") notFound();
  return current;
}

export async function requireAdminStepUp() {
  const current = await requireAdmin();
  if (!hasRecentStepUp(current)) redirect("/dashboard/settings/security?stepup=1");
  return current;
}
