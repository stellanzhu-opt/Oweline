import { getStripeMode } from "@/lib/stripe/provider";

/**
 * Tier gating by invoicing volume (industry-standard axis per market research:
 * Chaser uses revenue, Upflow uses invoiced volume; recovered-amount caps have
 * no precedent and create perverse incentives). All numbers are unvalidated
 * assumptions kept as constants for easy calibration.
 */

export type TierId = "free" | "starter" | "growth" | "scale";

export interface TierConfig {
  id: TierId;
  label: string;
  priceUsd: number;
  /** Monthly average invoiced volume cap in USD (last 90 days / 3). */
  invoiceCapUsd: number;
  /** Max rules per failure category (covers the 4-step default sequence). */
  maxRulesPerCategory: number;
  features: {
    approvals: boolean;
    csvExport: boolean;
    customRules: boolean;
    customDomain: boolean;
    notifications: boolean;
    gradualDelegation: boolean;
    multiContact: boolean;
    api: boolean;
  };
}

export const TIERS: Record<Exclude<TierId, "free">, TierConfig> = {
  starter: {
    id: "starter", label: "Starter", priceUsd: 49, invoiceCapUsd: 40_000, maxRulesPerCategory: 4,
    features: { approvals: true, csvExport: true, customRules: true, customDomain: false, notifications: false, gradualDelegation: false, multiContact: false, api: false },
  },
  growth: {
    id: "growth", label: "Growth", priceUsd: 119, invoiceCapUsd: 200_000, maxRulesPerCategory: Number.POSITIVE_INFINITY,
    features: { approvals: true, csvExport: true, customRules: true, customDomain: true, notifications: true, gradualDelegation: true, multiContact: true, api: false },
  },
  scale: {
    id: "scale", label: "Scale", priceUsd: 249, invoiceCapUsd: 1_000_000, maxRulesPerCategory: Number.POSITIVE_INFINITY,
    features: { approvals: true, csvExport: true, customRules: true, customDomain: true, notifications: true, gradualDelegation: true, multiContact: true, api: true },
  },
};

/** Free tier: keeps the local review build fully operable in mock mode. */
export const FREE_TIER: TierConfig = {
  id: "free", label: "Free (local review)", priceUsd: 0, invoiceCapUsd: Number.POSITIVE_INFINITY, maxRulesPerCategory: Number.POSITIVE_INFINITY,
  features: TIERS.growth.features,
};

export function tierForPlan(plan: string | null | undefined): TierConfig {
  if (!plan || plan === "free") return FREE_TIER;
  return TIERS[plan as Exclude<TierId, "free">] ?? FREE_TIER;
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
