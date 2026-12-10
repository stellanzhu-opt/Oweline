import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { stripeConnections } from "@/db/schema";
import {
  byoScope,
  encryptCredential,
  isUniqueViolation,
  validateByoKey,
} from "./byo-key";
import { canAddStripeConnection } from "@/lib/plans/access-policy";
import { getStripe } from "./live";

export type ProbeResult =
  | { ok: true; accountId: string; accountName: string | null }
  | { ok: false; reason: "invalid_key" | "invoices_scope_missing" | "auth_failed" };

/**
 * Verifies that a pasted key works and carries the minimum read scopes we need.
 * The key is used directly, never stored, until the probe succeeds.
 */
export async function probeRestrictedKey(rawKey: string): Promise<ProbeResult> {
  const validation = validateByoKey(rawKey);
  if (!validation.ok) return { ok: false, reason: "invalid_key" };
  const stripe = getStripe(rawKey.trim(), { timeout: 5000, maxNetworkRetries: 0 });
  let accountId: string;
  let accountName: string | null = null;
  try {
    // `null` retrieves the account that owns the key (Stripe's GET /v1/account).
    const account = await stripe.accounts.retrieve(null);
    accountId = account.id;
    const profile = (account as { business_profile?: { name?: string | null } }).business_profile;
    accountName = profile?.name ?? null;
  } catch {
    return { ok: false, reason: "auth_failed" };
  }
  try {
    // Cheap permission probe: the dunning engine is useless without invoice reads.
    await stripe.invoices.list({ limit: 1 });
  } catch {
    return { ok: false, reason: "invoices_scope_missing" };
  }
  return { ok: true, accountId, accountName };
}

export type SaveConnectionResult =
  | { ok: true; connectionId: string }
  | { ok: false; reason: "account_already_linked" | "connection_limit" };

/**
 * Stores a BYO-Key connection. One org may hold several Stripe accounts, so
 * this inserts a new row unless that exact account is already connected here.
 */
export async function saveByoConnection(input: {
  orgId: string;
  apiKey: string;
  webhookSecret?: string;
  accountId: string;
  label?: string;
  maxConnections: number;
}): Promise<SaveConnectionResult> {
  const values = {
    stripeAccountId: input.accountId,
    accessTokenEncrypted: encryptCredential(input.apiKey.trim(), input.orgId),
    webhookSecretEncrypted: input.webhookSecret?.trim()
      ? encryptCredential(input.webhookSecret.trim(), input.orgId)
      : null,
    scope: byoScope(),
    status: "active" as const,
    syncFailures: 0,
    syncStatus: null,
    syncAttemptedAt: null,
    syncDetails: null,
    lastSyncAt: null,
    label: input.label?.trim() || null,
  };

  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`stripe-connections:${input.orgId}`}))`);
      const [conflict] = await tx
        .select({ orgId: stripeConnections.orgId })
        .from(stripeConnections)
        .where(and(
          eq(stripeConnections.stripeAccountId, input.accountId),
          ne(stripeConnections.orgId, input.orgId),
        ))
        .limit(1);
      if (conflict) return { ok: false as const, reason: "account_already_linked" as const };

      const [existing] = await tx
        .select({ id: stripeConnections.id, status: stripeConnections.status })
        .from(stripeConnections)
        .where(and(
          eq(stripeConnections.orgId, input.orgId),
          eq(stripeConnections.stripeAccountId, input.accountId),
        ))
        .limit(1);
      const [activeCount] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(stripeConnections)
        .where(and(
          eq(stripeConnections.orgId, input.orgId),
          eq(stripeConnections.status, "active"),
          isNotNull(stripeConnections.stripeAccountId),
        ));
      if (!canAddStripeConnection({
        activeCount: Number(activeCount?.count ?? 0),
        maxConnections: input.maxConnections,
        existingAccount: existing?.status === "active",
      })) {
        return { ok: false as const, reason: "connection_limit" as const };
      }
      if (existing) {
        await tx.update(stripeConnections).set({
          ...values,
          sendLockedReason: sql`case when ${stripeConnections.sendLockedReason} = 'reconciliation_failed'
            then null else ${stripeConnections.sendLockedReason} end`,
        }).where(eq(stripeConnections.id, existing.id));
        return { ok: true as const, connectionId: existing.id };
      }

      const [inserted] = await tx
        .insert(stripeConnections)
        .values({ orgId: input.orgId, ...values })
        .returning({ id: stripeConnections.id });
      return { ok: true as const, connectionId: inserted.id };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return { ok: false, reason: "account_already_linked" };
    }
    throw error;
  }
}
