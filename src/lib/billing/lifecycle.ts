import { CATALOG, type Cycle, type Tier } from "./catalog";

/**
 * The one place that decides what a plan change means.
 *
 * Rules (product decisions, 2026-11-03):
 * - Same cycle, higher tier: takes effect as soon as the difference is paid.
 *   The current period keeps its original end date.
 * - Same cycle, lower tier: takes effect at the end of the paid period.
 * - Any cycle change: takes effect at the end of the paid period, whatever
 *   the tier does. Switching to a longer cycle is not a feature upgrade.
 */

export type ChangeKind = "upgrade" | "downgrade" | "cycle_change" | "refund";
export type ChangeDirection = ChangeKind | "none";
export type EffectiveAt = "immediate_after_payment" | "period_end";

export interface PlanSelection {
  tier: Tier;
  cycle: Cycle;
}

export interface PlanChangeDecision {
  direction: ChangeDirection;
  effectiveAt: EffectiveAt;
  /** Whether the customer is charged today. */
  chargesToday: boolean;
  /** Whether the customer must pay again at the end of the period. */
  requiresRecheckout: boolean;
  /** Whether the customer must pick which resources to keep. */
  requiresResourceSelection: boolean;
}

const TIER_RANK: Record<Tier, number> = { starter: 0, growth: 1 };

export function tierRank(tier: Tier): number {
  return TIER_RANK[tier] ?? 0;
}

export function sameSelection(from: PlanSelection, to: PlanSelection): boolean {
  return from.tier === to.tier && from.cycle === to.cycle;
}

/**
 * Two dimensions, decided separately. Tier decides the feature direction,
 * cycle decides the commitment direction. A change in either dimension is a
 * change; a change in both is always period-end.
 */
export function changeDirection(from: PlanSelection, to: PlanSelection): ChangeDirection {
  if (sameSelection(from, to)) return "none";
  const tierChanged = from.tier !== to.tier;
  const cycleChanged = from.cycle !== to.cycle;
  if (tierChanged && cycleChanged) return "cycle_change";
  if (tierChanged) return tierRank(to.tier) > tierRank(from.tier) ? "upgrade" : "downgrade";
  return "cycle_change";
}

export function planChangeDecision(
  from: PlanSelection,
  to: PlanSelection,
): PlanChangeDecision {
  const direction = changeDirection(from, to);
  if (direction === "none") {
    return {
      direction,
      effectiveAt: "period_end",
      chargesToday: false,
      requiresRecheckout: false,
      requiresResourceSelection: false,
    };
  }
  if (direction === "upgrade") {
    return {
      direction,
      effectiveAt: "immediate_after_payment",
      chargesToday: true,
      // The upgraded product renews on the original date, so the renewal is
      // automatic: no re-checkout is required.
      requiresRecheckout: false,
      requiresResourceSelection: false,
    };
  }
  return {
    direction,
    effectiveAt: "period_end",
    chargesToday: false,
    // A scheduled downgrade ends the current term: the customer pays again at
    // the end of the period to keep any access at all.
    requiresRecheckout: true,
    requiresResourceSelection: true,
  };
}

/** Price of one tier/cycle combination, in cents. */
export function selectionPriceCents(selection: PlanSelection): number {
  return CATALOG[selection.tier][selection.cycle];
}

/** Every self-serve transition: 2 tiers x 3 cycles on each side. */
export interface Transition {
  from: PlanSelection;
  to: PlanSelection;
  decision: PlanChangeDecision;
}

export function allTransitions(): Transition[] {
  const tiers: Tier[] = ["starter", "growth"];
  const cycles: Cycle[] = ["month", "quarter", "year"];
  const out: Transition[] = [];
  for (const fromTier of tiers) {
    for (const fromCycle of cycles) {
      for (const toTier of tiers) {
        for (const toCycle of cycles) {
          const from = { tier: fromTier, cycle: fromCycle };
          const to = { tier: toTier, cycle: toCycle };
          out.push({ from, to, decision: planChangeDecision(from, to) });
        }
      }
    }
  }
  return out;
}
