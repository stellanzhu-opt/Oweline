import { CATALOG, type Cycle, type Tier } from "./catalog";
import { prorate, type ProrationBreakdown } from "./proration";
import type { PlanSelection } from "./lifecycle";

/**
 * A quote explains what a change costs today.
 *
 * Creem has no documented quote endpoint, so this is always an ESTIMATE. The
 * interface says so explicitly and the UI must not present it as the amount
 * that will be charged to the cent: tax and the provider's own rounding are
 * not known here.
 */

export type QuoteKind = "estimate" | "provider";

export interface BillingQuote extends ProrationBreakdown {
  kind: QuoteKind;
  taxCents: number | null;
  currency: "USD";
  calculatedAt: Date;
  expiresAt: Date;
}

/** Fallback term length, only used when the provider did not send a start. */
const CYCLE_DAYS: Record<Cycle, number> = { month: 30, quarter: 90, year: 365 };

export interface QuoteInput {
  from: PlanSelection;
  to: PlanSelection;
  periodStart: Date | null;
  periodEnd: Date | null;
  now: Date;
  /** Minutes the estimate stays valid. */
  validMinutes?: number;
}

/**
 * Builds the estimate for a same-cycle upgrade: the unused part of the
 * current tier is credited and the target tier is charged for the remaining
 * days of the term that was already paid for.
 */
export function buildUpgradeQuote(input: QuoteInput): BillingQuote | null {
  if (!input.periodEnd) return null;
  const periodEnd = input.periodEnd;
  const periodStart =
    input.periodStart ?? new Date(periodEnd.getTime() - CYCLE_DAYS[input.from.cycle] * 86_400_000);
  const breakdown = prorate({
    oldPriceCents: CATALOG[input.from.tier][input.from.cycle],
    newPriceCents: CATALOG[input.to.tier][input.to.cycle],
    periodStart,
    periodEnd,
    now: input.now,
  });
  const validMinutes = input.validMinutes ?? 30;
  return {
    ...breakdown,
    kind: "estimate",
    taxCents: null,
    currency: "USD",
    calculatedAt: input.now,
    expiresAt: new Date(input.now.getTime() + validMinutes * 60_000),
  };
}

/** Price of the next term, used for "from {date} you pay {amount}". */
export function nextTermPriceCents(selection: PlanSelection): number {
  return CATALOG[selection.tier][selection.cycle];
}

export function selectionLabel(selection: PlanSelection): string {
  return `${selection.tier} ${selection.cycle}`;
}

export type { Cycle, Tier };
