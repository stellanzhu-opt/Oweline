/**
 * Re-export of the subscription-change decision matrix.
 *
 * The old file ranked tier and cycle on one axis, which made "monthly to
 * annual" look like an upgrade and "annual to monthly" look like a downgrade.
 * The matrix in lifecycle.ts decides the two dimensions separately and always
 * treats a cycle change as a period-end change.
 */
export {
  changeDirection,
  planChangeDecision,
  sameSelection,
  selectionPriceCents,
  tierRank,
  allTransitions,
  type ChangeDirection,
  type ChangeKind,
  type EffectiveAt,
  type PlanChangeDecision,
  type PlanSelection,
  type Transition,
} from "./lifecycle";
