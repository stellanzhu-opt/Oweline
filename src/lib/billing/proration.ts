/**
 * Proration math for mid-term plan changes.
 *
 * All money is handled in integer cents. A single division with explicit
 * half-up rounding happens once per value, so repeated intermediate rounding
 * can never drift the total by a cent.
 */

const DAY_MS = 86_400_000;

export interface ProrationInput {
  /** Current tier price for the whole term, in cents. */
  oldPriceCents: number;
  /** Target tier price for the whole term, in cents. */
  newPriceCents: number;
  periodStart: Date;
  periodEnd: Date;
  now: Date;
}

export interface ProrationBreakdown {
  /** Length of the paid term in whole days. */
  totalDays: number;
  /** Whole days left in the term at `now`. */
  remainingDays: number;
  /** Value of the unused part of the current tier, in cents. */
  creditCents: number;
  /** Price of the target tier for the remaining period, in cents. */
  chargeCents: number;
  /** What the customer pays today: charge - credit. Never negative. */
  netCents: number;
}

/**
 * Integer division with half-up rounding. `n` and `d` stay far below
 * Number.MAX_SAFE_INTEGER for every price and term we support.
 */
export function roundDiv(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

/** Whole days between two instants, rounded up. */
export function wholeDaysBetween(from: Date, to: Date): number {
  if (to.getTime() <= from.getTime()) return 0;
  return Math.ceil((to.getTime() - from.getTime()) / DAY_MS);
}

/**
 * Splits a paid term into "value already consumed" and "value still unused".
 * A term that has not started yet has no credit; a term that has already
 * ended has no remaining charge.
 */
export function prorate(input: ProrationInput): ProrationBreakdown {
  const totalDays = wholeDaysBetween(input.periodStart, input.periodEnd);
  const remainingDays = wholeDaysBetween(input.now, input.periodEnd);
  if (totalDays <= 0) {
    return { totalDays: 0, remainingDays: 0, creditCents: 0, chargeCents: 0, netCents: 0 };
  }
  const creditCents = roundDiv(input.oldPriceCents * remainingDays, totalDays);
  const chargeCents = roundDiv(input.newPriceCents * remainingDays, totalDays);
  return {
    totalDays,
    remainingDays,
    creditCents,
    chargeCents,
    netCents: Math.max(0, chargeCents - creditCents),
  };
}

/** Days left in the current UTC calendar month, and the length of that month. */
export function utcMonthProration(now: Date): { daysLeft: number; daysInMonth: number } {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  // Anchor the "day fraction" on whole UTC days, so a partial day never
  // produces a fractional cent.
  const dayIndex = Date.UTC(year, month, now.getUTCDate()) / DAY_MS;
  const monthStart = Date.UTC(year, month, 1) / DAY_MS;
  const daysLeft = Math.max(0, daysInMonth - (dayIndex - monthStart));
  return { daysLeft, daysInMonth };
}

/**
 * Extra monthly sending allowance granted by a mid-month upgrade.
 *
 * The increment is proportional to the time left in the UTC month, so an
 * upgrade one hour before month end cannot hand out a full month of quota.
 */
export function proratedMonthlyIncrement(
  oldLimit: number,
  newLimit: number,
  now: Date,
): number {
  if (newLimit <= oldLimit) return 0;
  const { daysLeft, daysInMonth } = utcMonthProration(now);
  if (daysInMonth <= 0 || daysLeft <= 0) return 0;
  return roundDiv((newLimit - oldLimit) * daysLeft, daysInMonth);
}

export function formatUsd(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}$${(abs / 100).toFixed(2)}`;
}
