import { and, eq, gte, inArray, isNotNull, isNull } from "drizzle-orm";
import { db } from "@/db";
import { invoices, dunningRules, orgs, stripeConnections } from "@/db/schema";
import { getOrgTier, isReadOnly } from "./plan";
import { monthlyInvoiceVolumeUsd, type TierConfig } from "./gating";
import { quotaState, type QuotaSnapshot, type QuotaState } from "./quota";

export type AccessAction =
  | "connect"
  | "disconnect"
  | "securityManage"
  | "manageRules"
  | "createRule"
  | "approve"
  | "autoApprove"
  | "notify"
  | "export"
  | "import"
  | "runDunning";

export interface UsageSnapshot {
  monthlyInvoiceVolumeUsd: number;
  invoiceCapUsd: number;
}

export type DenialReason = "read_only" | "feature" | "rule_limit" | "quota_exceeded";

export interface AccessDecision {
  allowed: boolean;
  reason?: DenialReason;
  tier: TierConfig;
  usage: UsageSnapshot;
  quota: QuotaSnapshot;
}

const ACTION_FEATURE: Record<AccessAction, keyof TierConfig["features"]> = {
  connect: "stripeConnection",
  disconnect: "stripeConnection",
  securityManage: "dashboards",
  manageRules: "customRules",
  createRule: "customRules",
  approve: "approvals",
  autoApprove: "gradualDelegation",
  notify: "notifications",
  export: "csvExport",
  import: "dataImport",
  runDunning: "customRules",
};

/**
 * Actions that stop being allowed once the volume grace window is over.
 * Approvals, sending, exporting and notifications are deliberately absent:
 * a customer past their cap must still be able to work their existing queue.
 */
const QUOTA_BLOCKED_ACTIONS: ReadonlySet<AccessAction> = new Set(["createRule", "import"]);

export function evaluateAccess(
  tier: TierConfig,
  action: AccessAction,
  usage: UsageSnapshot,
  options: {
    currentRulesInCategory?: number;
    quota?: QuotaState;
  } = {},
): AccessDecision {
  const quota: QuotaSnapshot = {
    state: options.quota ?? "ok",
    usageRatio: usage.invoiceCapUsd > 0 ? usage.monthlyInvoiceVolumeUsd / usage.invoiceCapUsd : 0,
    graceEndsAt: null,
    daysLeftInGrace: null,
  };

  if (isReadOnly(tier) && action !== "export") return { allowed: false, reason: "read_only", tier, usage, quota };
  if (!tier.features[ACTION_FEATURE[action]]) return { allowed: false, reason: "feature", tier, usage, quota };
  if (
    action === "autoApprove" &&
    !tier.features.customRules
  ) {
    return { allowed: false, reason: "feature", tier, usage, quota };
  }
  if (QUOTA_BLOCKED_ACTIONS.has(action) && quota.state === "exceeded") {
    return { allowed: false, reason: "quota_exceeded", tier, usage, quota };
  }
  if (
    action === "createRule" &&
    typeof options.currentRulesInCategory === "number" &&
    options.currentRulesInCategory >= tier.maxRulesPerCategory
  ) {
    return { allowed: false, reason: "rule_limit", tier, usage, quota };
  }
  return { allowed: true, tier, usage, quota };
}

export async function getOrgUsage(orgId: string, now = new Date()): Promise<UsageSnapshot> {
  const connIds = (await db
    .select({ id: stripeConnections.id })
    .from(stripeConnections)
    .where(and(
      eq(stripeConnections.orgId, orgId),
      eq(stripeConnections.status, "active"),
      isNotNull(stripeConnections.stripeAccountId),
    ))).map((connection) => connection.id);
  const { tier } = await getOrgTier(orgId, now);
  if (connIds.length === 0) {
    return { monthlyInvoiceVolumeUsd: 0, invoiceCapUsd: tier.invoiceCapUsd };
  }
  const cutoff = new Date(now.getTime() - 90 * 86_400_000);
  const rows = await db
    .select({
      amountDue: invoices.amountDue,
      amountTotal: invoices.amountTotal,
      currency: invoices.currency,
      createdAtStripe: invoices.createdAtStripe,
    })
    .from(invoices)
    .where(and(inArray(invoices.connectionId, connIds), gte(invoices.createdAtStripe, cutoff)));
  return {
    monthlyInvoiceVolumeUsd: monthlyInvoiceVolumeUsd(rows, now),
    invoiceCapUsd: tier.invoiceCapUsd,
  };
}

/**
 * Persists the first time an org crossed its cap, and clears it when usage
 * comes back under. Writes only on transitions so hot read paths stay cheap.
 */
async function persistQuotaTransition(
  orgId: string,
  usage: UsageSnapshot,
  snapshot: QuotaSnapshot,
  now: Date,
): Promise<void> {
  try {
    if (usage.monthlyInvoiceVolumeUsd > usage.invoiceCapUsd && Number.isFinite(usage.invoiceCapUsd)) {
      await db
        .update(orgs)
        .set({ quotaExceededSince: now })
        .where(and(eq(orgs.id, orgId), isNull(orgs.quotaExceededSince)));
    } else if (usage.monthlyInvoiceVolumeUsd <= usage.invoiceCapUsd) {
      await db
        .update(orgs)
        .set({ quotaExceededSince: null })
        .where(and(eq(orgs.id, orgId), isNotNull(orgs.quotaExceededSince)));
    }
  } catch {
    // Quota bookkeeping must never break an authorization decision.
  }
}

export async function checkOrgAccess(
  orgId: string,
  action: AccessAction,
  options: {
    category?: string;
    currentRulesInCategory?: number;
    now?: Date;
  } = {},
): Promise<AccessDecision> {
  const now = options.now ?? new Date();
  const { tier } = await getOrgTier(orgId, now);
  const usage = await getOrgUsage(orgId, now);

  const [orgRow] = await db
    .select({ quotaExceededSince: orgs.quotaExceededSince })
    .from(orgs)
    .where(eq(orgs.id, orgId))
    .limit(1);

  const snapshot = quotaState({
    usageUsd: usage.monthlyInvoiceVolumeUsd,
    capUsd: usage.invoiceCapUsd,
    exceededSince: orgRow?.quotaExceededSince ?? null,
    now,
  });
  await persistQuotaTransition(orgId, usage, snapshot, now);

  let currentRulesInCategory = options.currentRulesInCategory;
  if (action === "createRule" && options.category && currentRulesInCategory === undefined) {
    const rows = await db
      .select({ id: dunningRules.id })
      .from(dunningRules)
      .where(and(
        eq(dunningRules.orgId, orgId),
        eq(dunningRules.category, options.category as "soft" | "expired" | "hard" | "invoice_unpaid"),
        eq(dunningRules.enabled, true),
      ));
    currentRulesInCategory = rows.length;
  }

  const decision = evaluateAccess(tier, action, usage, {
    currentRulesInCategory,
    quota: snapshot.state,
  });
  return { ...decision, quota: snapshot };
}
