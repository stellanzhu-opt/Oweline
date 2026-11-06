import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { securityEvents } from "@/db/schema";
import { hashIdentifier } from "@/lib/crypto";

const RISK_WINDOW_MS = 15 * 60_000;
const RISK_THRESHOLD = 3;

/**
 * True when the failure is "security_events does not exist yet" — a fresh
 * embedded database or a migration that has not run. Any other error is a real
 * failure and must propagate.
 */
function isMissingSecurityEventsTable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; message?: unknown };
  if (candidate.code === "42P01") return true;
  const message = typeof candidate.message === "string" ? candidate.message : "";
  return /relation\s+"?security_events"?\s+does not exist/i.test(message);
}

async function hasRecentFailures(input: {
  ipHash?: string | null;
  email?: string | null;
  cutoff: Date;
}): Promise<boolean> {
  if (input.ipHash) {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(securityEvents)
      .where(and(
        eq(securityEvents.type, "login.failed"),
        eq(securityEvents.ipHash, input.ipHash),
        gte(securityEvents.createdAt, input.cutoff),
      ));
    if (Number(row?.count ?? 0) >= RISK_THRESHOLD) return true;
  }

  if (input.email) {
    const emailHash = hashIdentifier(`login-risk:${input.email.trim().toLowerCase()}`);
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(securityEvents)
      .where(and(
        eq(securityEvents.type, "login.failed"),
        sql`${securityEvents.metadata}->>'emailHash' = ${emailHash}`,
        gte(securityEvents.createdAt, input.cutoff),
      ));
    if (Number(row?.count ?? 0) >= RISK_THRESHOLD) return true;
  }

  return false;
}

/**
 * Risk-triggered Turnstile on the password login form. We only challenge after
 * repeated failures from the same IP or against the same email, so a normal
 * login keeps its low friction.
 */
export async function shouldRequireLoginTurnstile(input: {
  ipHash?: string | null;
  email?: string | null;
  now?: Date;
}): Promise<boolean> {
  const now = input.now ?? new Date();
  const cutoff = new Date(now.getTime() - RISK_WINDOW_MS);

  try {
    return await hasRecentFailures({ ipHash: input.ipHash, email: input.email, cutoff });
  } catch (error) {
    // A missing table means no history to evaluate yet; do not 500 the page.
    if (isMissingSecurityEventsTable(error)) return false;
    throw error;
  }
}
