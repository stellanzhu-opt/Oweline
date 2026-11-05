import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Retention policy for operational records.
 *
 * The published privacy policy promises that operational data is removed
 * after a defined period, so the periods live in code instead of only in the
 * legal text. Billing records (invoices, transactions, entitlements) are NOT
 * touched here: they are kept for the accounting period and are out of scope
 * for this job.
 */
export const RETENTION_DAYS = {
  /** Provider event log used for idempotency and replay. */
  providerEvents: 90,
  /** Finished outbound webhook deliveries. */
  webhookDeliveries: 90,
  /** Security events. */
  securityEvents: 365,
  /** Outbound mail queue rows. */
  emailOutbox: 90,
  /** System mail log. */
  systemMailLog: 90,
  /** Per-recipient delivery rows. */
  emailDeliveries: 90,
  /** Individual delivery attempts. */
  emailDeliveryAttempts: 90,
  /** Authentication and login challenges. */
  authChallenges: 1,
  loginChallenges: 1,
  /** Rate limit buckets. */
  rateLimitBuckets: 2,
} as const;

export interface RetentionPurgeResult {
  deleted: Record<string, number>;
  failed: Record<string, string>;
}

/**
 * Deletes expired operational rows. Every statement is independent: a table
 * that does not exist yet (or a column that was renamed) is reported as a
 * failure and does not stop the remaining cleanups.
 */
export async function purgeExpiredRecords(): Promise<RetentionPurgeResult> {
  const deleted: Record<string, number> = {};
  const failed: Record<string, string> = {};

  const statements: Array<[keyof typeof RETENTION_DAYS, string]> = [
    [
      "providerEvents",
      `delete from provider_events
         where created_at < now() - interval '${RETENTION_DAYS.providerEvents} days'
           and processed_at is not null`,
    ],
    [
      "webhookDeliveries",
      `delete from webhook_deliveries
         where created_at < now() - interval '${RETENTION_DAYS.webhookDeliveries} days'
           and status in ('delivered', 'failed')`,
    ],
    [
      "securityEvents",
      `delete from security_events
         where created_at < now() - interval '${RETENTION_DAYS.securityEvents} days'`,
    ],
    [
      "emailOutbox",
      `delete from email_outbox
         where created_at < now() - interval '${RETENTION_DAYS.emailOutbox} days'`,
    ],
    [
      "systemMailLog",
      `delete from system_mail_log
         where created_at < now() - interval '${RETENTION_DAYS.systemMailLog} days'`,
    ],
    [
      "emailDeliveries",
      `delete from email_deliveries
         where created_at < now() - interval '${RETENTION_DAYS.emailDeliveries} days'`,
    ],
    [
      "emailDeliveryAttempts",
      `delete from email_delivery_attempts
         where created_at < now() - interval '${RETENTION_DAYS.emailDeliveryAttempts} days'`,
    ],
    [
      "authChallenges",
      `delete from auth_challenges
         where created_at < now() - interval '${RETENTION_DAYS.authChallenges} days'`,
    ],
    [
      "loginChallenges",
      `delete from login_challenges
         where created_at < now() - interval '${RETENTION_DAYS.loginChallenges} days'`,
    ],
    [
      "rateLimitBuckets",
      `delete from rate_limit_buckets
         where created_at < now() - interval '${RETENTION_DAYS.rateLimitBuckets} days'`,
    ],
  ];

  for (const [name, statement] of statements) {
    try {
      const result = await db.execute(sql.raw(statement));
      const count = Array.isArray(result) ? Number(result[0]?.count ?? 0) : Number((result as { count?: number })?.count ?? 0);
      deleted[name] = Number.isFinite(count) ? count : 0;
    } catch (error) {
      failed[name] = error instanceof Error ? error.message : String(error);
    }
  }

  return { deleted, failed };
}