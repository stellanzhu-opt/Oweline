/**
 * Next.js instrumentation hook. Production misconfiguration must fail fast
 * at boot instead of degrading silently at request time (e.g. missing HSTS,
 * disabled cron auth, unreachable billing keys).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (process.env.NODE_ENV !== "production") return;
  const { productionEnvIssues, formatEnvIssues } = await import("@/lib/env");
  const issues = productionEnvIssues();
  if (issues.length > 0) {
    throw new Error(
      `Invalid production environment configuration (${issues.length} issue(s)): ${formatEnvIssues(issues)}`,
    );
  }
}
