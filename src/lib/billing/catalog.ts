/**
 * Single source of truth for Oweline pricing.
 *
 * All amounts are USD cents. Every page, checkout call and webhook check reads
 * from this module: hardcoded dollar amounts in components are a bug.
 */

export type Tier = "starter" | "growth";
export type Cycle = "month" | "quarter" | "year";

export const CYCLES: readonly Cycle[] = ["month", "quarter", "year"];
export const TIER_IDS: readonly Tier[] = ["starter", "growth"];

export const CYCLE_MONTHS: Record<Cycle, number> = {
  month: 1,
  quarter: 3,
  year: 12,
};

/** Creem's native recurring presets (verified against docs.creem.io). */
export const CYCLE_TO_CREEM_PERIOD: Record<Cycle, string> = {
  month: "every-month",
  quarter: "every-three-months",
  year: "every-year",
};

export const CATALOG_VERSION = 1;

export const CATALOG: Record<Tier, Record<Cycle, number>> = {
  starter: { month: 4_900, quarter: 13_200, year: 46_800 },
  growth: { month: 11_900, quarter: 32_100, year: 114_000 },
};

export function isTier(value: unknown): value is Tier {
  return value === "starter" || value === "growth";
}

export function isCycle(value: unknown): value is Cycle {
  return value === "month" || value === "quarter" || value === "year";
}

export function catalogPriceCents(tier: Tier, cycle: Cycle): number {
  return CATALOG[tier][cycle];
}

/**
 * Per-month equivalent. Quarterly and annual totals are chosen so the result is
 * always an integer; a non-integer would mean the catalog itself is invalid.
 */
export function perMonthCents(tier: Tier, cycle: Cycle): number {
  const total = CATALOG[tier][cycle];
  const months = CYCLE_MONTHS[cycle];
  if (total % months !== 0) {
    throw new Error(`catalog price not divisible: ${tier}/${cycle}`);
  }
  return total / months;
}

export interface Savings {
  perMonthCents: number;
  savedPerMonthCents: number;
  savedTotalCents: number;
  /** Rounded down so the UI never overstates the discount. */
  pctOff: number;
  /** e.g. 2.4 months free; 0 for monthly. */
  freeMonths: number;
}

export function savings(tier: Tier, cycle: Cycle): Savings {
  const monthly = CATALOG[tier].month;
  const months = CYCLE_MONTHS[cycle];
  const perMonth = perMonthCents(tier, cycle);
  const savedPerMonth = monthly - perMonth;
  const savedTotal = monthly * months - CATALOG[tier][cycle];
  return {
    perMonthCents: perMonth,
    savedPerMonthCents: savedPerMonth,
    savedTotalCents: savedTotal,
    pctOff: Math.floor((savedPerMonth / monthly) * 100),
    freeMonths: Math.floor((savedTotal / monthly) * 10) / 10,
  };
}

/** How much cheaper annual is than quarterly, per month. */
export function vsQuarterly(tier: Tier): number {
  return perMonthCents(tier, "quarter") - perMonthCents(tier, "year");
}

/**
 * Catalog invariants used by tests. Returns a list of human-readable problems
 * so a bad price edit fails the suite instead of shipping.
 */
export function catalogInvariantIssues(): string[] {
  const issues: string[] = [];
  for (const tier of TIER_IDS) {
    const monthly = CATALOG[tier].month;
    const quarterly = perMonthCents(tier, "quarter");
    const annual = perMonthCents(tier, "year");
    if (!(monthly > quarterly)) {
      issues.push(`${tier}: monthly (${monthly}) must exceed quarterly-equivalent (${quarterly})`);
    }
    if (!(quarterly > annual)) {
      issues.push(`${tier}: quarterly-equivalent (${quarterly}) must exceed annual-equivalent (${annual})`);
    }
    for (const cycle of CYCLES) {
      if (CATALOG[tier][cycle] % CYCLE_MONTHS[cycle] !== 0) {
        issues.push(`${tier}/${cycle}: total not divisible by ${CYCLE_MONTHS[cycle]}`);
      }
    }
  }
  return issues;
}
