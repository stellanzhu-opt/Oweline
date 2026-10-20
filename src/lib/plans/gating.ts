import { getStripeMode } from "@/lib/stripe/provider";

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
 * - Growth = unlimited rules, advanced routing, Slack seat, custom domain, AI
 *   drafting (the last three marked "coming soon" on the billing page).
 * - Scale = API/webhooks (coming soon) on top of Growth.
 */

export type TierId = "free" | "read_only" | "trial" | "starter" | "growth" | "scale";

export interface TierConfig {
  id: TierId;
  label: string;
  priceUsd: number;
  /** Monthly average invoiced volume cap in USD (last 90 days / 3). */
  invoiceCapUsd: number;
  /** Max rules per failure category (covers the 4-step default sequence). */
  maxRulesPerCategory: number;
  /** Days remaining for a trial state (null = not a trial). */
  trialDays?: number;
  features: {
    /** Dashboards + health check are visible in every state. */
    dashboards: boolean;
    approvals: boolean;
    csvExport: boolean;
    customRules: boolean;
    customDomain: boolean;
    /** Email notifications (approval digests, payment alerts). */
    notifications: boolean;
    /** Per-category one-click auto-send after earned trust. */
    gradualDelegation: boolean;
    /** Basic billing-contact CC on outbound emails. */
    basicContact: boolean;
    /** Project/role-level routing across multiple billing contacts. */
    advancedRouting: boolean;
    /** Slack notifications (V1.3). */
    slack: boolean;
    /** AI email drafting (V1.3). */
    aiDrafting: boolean;
    api: boolean;
  };
}

export const TIERS: Record<Exclude<TierId, "free" | "read_only" | "trial">, TierConfig> = {
  starter: {
    id: "starter", label: "Starter", priceUsd: 49, invoiceCapUsd: 40_000, maxRulesPerCategory: 4,
    features: {
      dashboards: true, approvals: true, csvExport: true, customRules: true, customDomain: false,
      notifications: true, gradualDelegation: true, basicContact: true, advancedRouting: false,
      slack: false, aiDrafting: false, api: false,
    },
  },
  growth: {
    id: "growth", label: "Growth", priceUsd: 119, invoiceCapUsd: 200_000, maxRulesPerCategory: Number.POSITIVE_INFINITY,
    features: {
      dashboards: true, approvals: true, csvExport: true, customRules: true, customDomain: true,
      notifications: true, gradualDelegation: true, basicContact: true, advancedRouting: true,
      slack: true, aiDrafting: true, api: false,
    },
  },
  scale: {
    id: "scale", label: "Scale", priceUsd: 249, invoiceCapUsd: 1_000_000, maxRulesPerCategory: Number.POSITIVE_INFINITY,
    features: {
      dashboards: true, approvals: true, csvExport: true, customRules: true, customDomain: true,
      notifications: true, gradualDelegation: true, basicContact: true, advancedRouting: true,
      slack: true, aiDrafting: true, api: true,
    },
  },
};

/** 14-day full-access trial (industry median duration; no credit card). */
export const TRIAL_DAYS = 14;
export const TRIAL_TIER: TierConfig = {
  id: "trial", label: "Trial", priceUsd: 0, invoiceCapUsd: Number.POSITIVE_INFINITY,
  maxRulesPerCategory: Number.POSITIVE_INFINITY, trialDays: TRIAL_DAYS,
  features: TIERS.growth.features,
};

/** Expired-trial / canceled state: read-only dashboards + health check (Upflow Discover pattern). */
export const READ_ONLY_TIER: TierConfig = {
  id: "read_only", label: "Read-only", priceUsd: 0, invoiceCapUsd: 0, maxRulesPerCategory: 0,
  features: {
    dashboards: true, approvals: false, csvExport: false, customRules: false, customDomain: false,
    notifications: false, gradualDelegation: false, basicContact: false, advancedRouting: false,
    slack: false, aiDrafting: false, api: false,
  },
};

/** Demo-account-only tier: keeps the local review build fully operable in mock mode. */
export const FREE_TIER: TierConfig = {
  id: "free", label: "Free (local review)", priceUsd: 0, invoiceCapUsd: Number.POSITIVE_INFINITY,
  maxRulesPerCategory: Number.POSITIVE_INFINITY,
  features: TIERS.growth.features,
};

/** Pure resolver: plans_billing row -> effective tier (lazy trial downgrade, no cron needed). */
export function resolvePlanRow(
  row: { plan: string | null; status: string | null; trialEndsAt: Date | null } | undefined,
  now = new Date(),
): TierConfig {
  if (!row || !row.plan) return READ_ONLY_TIER;
  if (row.plan === "free") return FREE_TIER;
  if (row.plan === "trial") {
    return row.trialEndsAt && row.trialEndsAt.getTime() > now.getTime() ? TRIAL_TIER : READ_ONLY_TIER;
  }
  if (row.plan === "read_only") return READ_ONLY_TIER;
  const t = TIERS[row.plan as "starter" | "growth" | "scale"];
  if (!t) return READ_ONLY_TIER;
  // Canceled subscriptions fall back to read-only; past_due keeps a grace window.
  if (row.status === "canceled") return READ_ONLY_TIER;
  return t;
}

/** Monthly average invoiced volume over the last 90 days, in dollars. */
export function monthlyInvoiceVolumeUsd(
  invoices: { amountDue: number; createdAtStripe: Date }[],
  now = new Date(),
): number {
  const cutoff = new Date(now.getTime() - 90 * 86_400_000);
  const sum = invoices
    .filter((inv) => inv.createdAtStripe >= cutoff)
    .reduce((acc, inv) => acc + inv.amountDue, 0);
  return sum / 100 / 3;
}

export function tierAllows(tier: TierConfig, feature: keyof TierConfig["features"]): boolean {
  return tier.features[feature];
}

/** Rule-count gate: defaults seed 4 rules per category, so the cap covers them. */
export function canAddRule(tier: TierConfig, currentRulesInCategory: number): boolean {
  return currentRulesInCategory < tier.maxRulesPerCategory;
}