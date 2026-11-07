/**
 * Decides whether the billing page may offer a self-serve cancellation.
 *
 * Cancellation is deliberately NOT gated by the BILLING_SELF_SERVE_* flags:
 * those control plan changes, while stopping a renewal is a legal obligation.
 * The only requirements are an actual Creem subscription, a state that can
 * still be cancelled, and no cancellation already scheduled.
 */
export interface SubscriptionRowLike {
  stripeSubscriptionId?: string | null;
  billingSource?: string | null;
  cancelAtPeriodEnd?: boolean | null;
  status?: string | null;
}

export const CANCELLABLE_STATUSES = ["active", "past_due"] as const;

export function subscriptionCancellable(row: SubscriptionRowLike | null | undefined): boolean {
  if (!row?.stripeSubscriptionId) return false;
  if (row.billingSource !== "creem") return false;
  if (row.cancelAtPeriodEnd) return false;
  return CANCELLABLE_STATUSES.includes(row.status as (typeof CANCELLABLE_STATUSES)[number]);
}
