import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { securityEvents } from "@/db/schema";
import { hashIdentifier } from "@/lib/crypto";

const RISK_WINDOW_MS = 15 * 60_000;
const RISK_THRESHOLD = 3;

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

  if (input.ipHash) {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(securityEvents)
      .where(and(
        eq(securityEvents.type, "login.failed"),
        eq(securityEvents.ipHash, input.ipHash),
        gte(securityEvents.createdAt, cutoff),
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
        gte(securityEvents.createdAt, cutoff),
      ));
    if (Number(row?.count ?? 0) >= RISK_THRESHOLD) return true;
  }

  return false;
}
