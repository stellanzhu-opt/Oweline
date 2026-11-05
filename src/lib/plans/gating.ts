
import { CATALOG } from "@/lib/billing/catalog";

/**
 * Tier gating by invoicing volume (industry-standard axis per market research:
 * Chaser uses revenue, Upflow uses invoiced volume; recovered-amount caps have
 * no precedent and create perverse incentives). All numbers are unvalidated
 * assumptions kept as constants for easy calibration.
 *
 * V1.2 reallocation (per market research: mid-tier differentiation should lean
 * on volume bandwidth + automation depth, not single feature locks):
 * - Starter gains basic billing-contact CC + gradual auto-delegation + email
 *   notifications; custom rules stay a QUANTITY cap (4/category), not a lock.
 * - Growth = unlimited rules, advanced billing-contact routing and larger
 *   volume. Unimplemented roadmap features remain false until they ship.
 */

export type TierId = "demo" | "read_only" | "trial" | "starter" | "growth" | "scale";
export type PaidTierId = "starter" | "growth" | "scale";

/** Plans that can be purchased self-serve. Scale is sales-led until its promises are implemented. */
export const SELF_SERVE_TIER_IDS = ["starter", "growth"] as const satisfies readonly PaidTierId[];
export const PAID_TIER_IDS = ["starter", "growth", "scale"] as const satisfies readonly PaidTierId[];
export const PLAN_GRACE_DAYS = 7;
export const BILLING_SYNC_STALE_HOURS = 48;

export interface TierConfig {
  id: TierId;
  label: string;
  /** Public self-serve price. Sales-led plans use null instead of a fake price. */
  priceUsd: number | null;
  /** Monthly average invoiced volume cap in USD (last 90 days / 3). */
  invoiceCapUsd: number;
  /** Anti-abuse guardrail, identical across paid tiers. Only enabled rules count. */
  maxRulesPerCategory: number;
  /** Per-email recipient ceiling: primary + billing contacts + rule recipients. */
  maxRecipientsPerEmail: number;
  /** How many Stripe accounts one workspace may connect. */
  maxStripeConnections: number;
  /** Custom sending domains allowed by this tier. */
  maxSendingDomains: number;
  /** Verified Reply-To addresses retained by the workspace. */
  maxReplyToAddresses: number;
  /** OAuth mailbox connections (Gmail now, future Outlook shares this pool). */
  maxMailboxConnections: number;
  /** Whether organization/connection custom From identities may be used. */
  customSendingDomain: boolean;
  /** Rule conditioning (amount / customer age / Stripe metadata). */
  ruleConditions: boolean;
  /** Slack delivery of internal notifications. */
  slackNotifications: boolean;
  /** Export or share the monthly recovery report outside the app. */
  reportExport: boolean;
  /** Outbound webhook endpoints for customer-side integrations. */
  outboundWebhooks: boolean;
  /** Days remaining for a trial state (null = not a trial). */
  trialDays?: number;
  features: {
    /** Dashboards + health check are visible in every state. */
    dashboards: boolean;
    stripeConnection: boolean;
    approvals: boolean;
    csvExport: boolean;
    customRules: boolean;
    /** Email notifications (approval digests, payment alerts). */
    notifications: boolean;
    /** Per-category one-click auto-send after earned trust. */
    gradualDelegation: boolean;
    /** Import and confirm historical Stripe invoices. */
    dataImport: boolean;
  };
}

export const TIERS: Record<PaidTierId, TierConfig> = {
  starter: {
    id: "starter", label: "Starter", priceUsd: CATALOG.starter.month / 100, invoiceCapUsd: 40_000,
    maxRulesPerCategory: 8, maxRecipientsPerEmail: 3, maxStripeConnections: 1,
    maxSendingDomains: 0, maxReplyToAddresses: 1, customSendingDomain: false,
    maxMailboxConnections: 0,
    ruleConditions: false, slackNotifications: false, reportExport: false, outboundWebhooks: false,
    features: {
      dashboards: true, approvals: true, csvExport: true, customRules: true,
      stripeConnection: true,
      notifications: true, gradualDelegation: true,
      dataImport: true,
    },
  },
  growth: {
    id: "growth", label: "Growth", priceUsd: CATALOG.growth.month / 100, invoiceCapUsd: 200_000,
    maxRulesPerCategory: 8, maxRecipientsPerEmail: 10, maxStripeConnections: 3,
    maxSendingDomains: 1, maxReplyToAddresses: 3, customSendingDomain: true,
    maxMailboxConnections: 1,
    ruleConditions: true, slackNotifications: true, reportExport: true, outboundWebhooks: true,
    features: {
      dashboards: true, approvals: true, csvExport: true, customRules: true,
      stripeConnection: true,
      notifications: true, gradualDelegation: true,
      dataImport: true,
    },
  },
  scale: {
    id: "scale", label: "Scale", priceUsd: null, invoiceCapUsd: Number.POSITIVE_INFINITY,
    maxRulesPerCategory: 8, maxRecipientsPerEmail: 20, maxStripeConnections: 10,
    maxSendingDomains: 3, maxReplyToAddresses: 10, customSendingDomain: true,
    maxMailboxConnections: 3,
    ruleConditions: true, slackNotifications: true, reportExport: true, outboundWebhooks: true,
    features: {
      dashboards: true, approvals: true, csvExport: true, customRules: true,
      stripeConnection: true,
      notifications: true, gradualDelegation: true,
      dataImport: true,
    },
  },
};

/** 14-day full-access trial (industry median duration; no credit card). */
export const TRIAL_DAYS = 14;
export const TRIAL_TIER: TierConfig = {
  ...TIERS.growth,
  id: "trial",
  label: "Trial",
  priceUsd: 0,
  trialDays: TRIAL_DAYS,
  features: TIERS.growth.features,
};

/** Expired-trial / canceled state: read-only dashboards + health check (Upflow Discover pattern). */
export const READ_ONLY_TIER: TierConfig = {
  id: "read_only", label: "Read-only", priceUsd: 0, invoiceCapUsd: 0,
  maxRulesPerCategory: 0, maxRecipientsPerEmail: 0, maxStripeConnections: 0,
  maxSendingDomains: 0, maxReplyToAddresses: 0, customSendingDomain: false,
  maxMailboxConnections: 0,
  ruleConditions: false, slackNotifications: false, reportExport: false, outboundWebhooks: false,
  features: {
    dashboards: true, stripeConnection: false, approvals: false, csvExport: true, customRules: false,
    notifications: false, gradualDelegation: false,
    dataImport: false,
  },
};

/** Demo-account-only tier: keeps the local review build fully operable in mock mode. */
export const DEMO_TIER: TierConfig = {
  id: "demo", label: "Demo (local review)", priceUsd: 0, invoiceCapUsd: Number.POSITIVE_INFINITY,
  maxRulesPerCategory: 8, maxRecipientsPerEmail: 10, maxStripeConnections: 3,
  maxSendingDomains: 1, maxReplyToAddresses: 3, customSendingDomain: true,
  maxMailboxConnections: 1,
  ruleConditions: true, slackNotifications: true, reportExport: true, outboundWebhooks: true,
  features: TIERS.growth.features,
};

/** @deprecated use DEMO_TIER. Kept for compatibility with earlier tests/imports. */
export const FREE_TIER = DEMO_TIER;

/** Pure resolver: plans_billing row -> effective tier (lazy trial downgrade, no cron needed). */
export function resolvePlanRow(
  row: {
    plan: string | null;
    status: string | null;
    trialEndsAt: Date | null;
    pastDueSince?: Date | null;
    currentPeriodEnd?: Date | null;
    cancelAtPeriodEnd?: boolean | null;
    billingHold?: boolean | null;
    lastSyncedAt?: Date | null;
  } | undefined,
  now = new Date(),
  options: { isDemo?: boolean } = {},
): TierConfig {
  if (!row || !row.plan) return READ_ONLY_TIER;
  // A persisted `free` row is only a demo escape hatch. Real users with an
  // unknown/free legacy state must never receive unlimited sending rights.
  if (row.plan === "free" || row.plan === "demo") return options.isDemo ? DEMO_TIER : READ_ONLY_TIER;
  if (row.plan === "trial") {
    return row.trialEndsAt && row.trialEndsAt.getTime() > now.getTime() ? TRIAL_TIER : READ_ONLY_TIER;
  }
  if (row.plan === "read_only") return READ_ONLY_TIER;
  const t = TIERS[row.plan as "starter" | "growth" | "scale"];
  if (!t) return READ_ONLY_TIER;
  if (row.billingHold) return READ_ONLY_TIER;
  if (row.status === "trialing") {
    if (!row.currentPeriodEnd) return READ_ONLY_TIER;
    const staleAt = row.currentPeriodEnd.getTime() + BILLING_SYNC_STALE_HOURS * 3_600_000;
    if (now.getTime() > staleAt) return READ_ONLY_TIER;
    return t;
  }
  if (row.status === "active") {
    if (!row.currentPeriodEnd) return READ_ONLY_TIER;
    const staleAt = row.currentPeriodEnd.getTime() + BILLING_SYNC_STALE_HOURS * 3_600_000;
    if (now.getTime() > staleAt) return READ_ONLY_TIER;
    return t;
  }
  if (row.status === "past_due") {
    if (!row.pastDueSince) return READ_ONLY_TIER;
    return now.getTime() <= row.pastDueSince.getTime() + PLAN_GRACE_DAYS * 86_400_000
      ? t
      : READ_ONLY_TIER;
  }
  return READ_ONLY_TIER;
}

/** Monthly average invoiced volume over the last 90 days, in dollars. */
export function monthlyInvoiceVolumeUsd(
  invoices: { amountDue: number; amountTotal?: number | null; currency?: string | null; createdAtStripe: Date }[],
  now = new Date(),
): number {
  const cutoff = new Date(now.getTime() - 90 * 86_400_000);
  const recent = invoices.filter((inv) => inv.createdAtStripe >= cutoff);
  // Currency conversion is not implemented. Treat mixed/non-USD volume as
  // over-limit so a workspace cannot bypass its tier cap by invoicing in
  // another currency.
  if (recent.some((inv) => (inv.currency ?? "usd").toLowerCase() !== "usd")) {
    return Number.POSITIVE_INFINITY;
  }
  const sum = recent
    .reduce((acc, inv) => acc + (inv.amountTotal ?? inv.amountDue), 0);
  return sum / 100 / 3;
}

export function tierAllows(tier: TierConfig, feature: keyof TierConfig["features"]): boolean {
  return tier.features[feature];
}

/** Rule-count gate: defaults seed 4 rules per category, so the cap covers them. */
export function canAddRule(tier: TierConfig, currentRulesInCategory: number): boolean {
  return currentRulesInCategory < tier.maxRulesPerCategory;
}
