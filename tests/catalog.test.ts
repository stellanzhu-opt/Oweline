import { describe, expect, it } from "vitest";
import {
  CATALOG,
  CYCLE_MONTHS,
  CYCLE_TO_CREEM_PERIOD,
  CYCLES,
  catalogInvariantIssues,
  catalogPriceCents,
  isCycle,
  isTier,
  perMonthCents,
  savings,
  vsQuarterly,
} from "@/lib/billing/catalog";

describe("pricing catalog invariants", () => {
  it("has no structural problems", () => {
    expect(catalogInvariantIssues()).toEqual([]);
  });

  it("keeps every per-month equivalent an integer", () => {
    for (const tier of ["starter", "growth"] as const) {
      for (const cycle of CYCLES) {
        expect(Number.isInteger(perMonthCents(tier, cycle))).toBe(true);
      }
    }
  });

  it("enforces monthly > quarterly > annual per-month", () => {
    expect(perMonthCents("starter", "month")).toBe(4900);
    expect(perMonthCents("starter", "quarter")).toBe(4400);
    expect(perMonthCents("starter", "year")).toBe(3900);
    expect(perMonthCents("growth", "month")).toBe(11900);
    expect(perMonthCents("growth", "quarter")).toBe(10700);
    expect(perMonthCents("growth", "year")).toBe(9500);
  });

  it("keeps the published list prices", () => {
    expect(CATALOG.starter).toEqual({ month: 4900, quarter: 13200, year: 46800 });
    expect(CATALOG.growth).toEqual({ month: 11900, quarter: 32100, year: 114000 });
  });
});

describe("savings", () => {
  it("reports Starter quarterly savings", () => {
    expect(savings("starter", "quarter")).toEqual({
      perMonthCents: 4400,
      savedPerMonthCents: 500,
      savedTotalCents: 1500,
      pctOff: 10,
      freeMonths: 0.3,
    });
  });

  it("reports Starter annual savings", () => {
    expect(savings("starter", "year")).toEqual({
      perMonthCents: 3900,
      savedPerMonthCents: 1000,
      savedTotalCents: 12000,
      pctOff: 20,
      freeMonths: 2.4,
    });
  });

  it("reports Growth quarterly savings", () => {
    expect(savings("growth", "quarter")).toMatchObject({
      perMonthCents: 10700,
      savedPerMonthCents: 1200,
      savedTotalCents: 3600,
      pctOff: 10,
    });
  });

  it("reports Growth annual savings", () => {
    expect(savings("growth", "year")).toMatchObject({
      perMonthCents: 9500,
      savedPerMonthCents: 2400,
      savedTotalCents: 28800,
      pctOff: 20,
      freeMonths: 2.4,
    });
  });

  it("has no savings on monthly billing", () => {
    expect(savings("growth", "month")).toMatchObject({ savedPerMonthCents: 0, pctOff: 0, freeMonths: 0 });
  });

  it("never overstates the discount percentage", () => {
    for (const tier of ["starter", "growth"] as const) {
      for (const cycle of CYCLES) {
        const s = savings(tier, cycle);
        const exact = (s.savedPerMonthCents / CATALOG[tier].month) * 100;
        expect(s.pctOff).toBeLessThanOrEqual(exact);
      }
    }
  });
});

describe("cross-cycle comparison", () => {
  it("computes the extra monthly saving of annual vs quarterly", () => {
    expect(vsQuarterly("starter")).toBe(500);
    expect(vsQuarterly("growth")).toBe(1200);
  });
});

describe("guards and Creem period mapping", () => {
  it("recognises only valid tiers and cycles", () => {
    expect(isTier("starter")).toBe(true);
    expect(isTier("scale")).toBe(false);
    expect(isTier(undefined)).toBe(false);
    expect(isCycle("quarter")).toBe(true);
    expect(isCycle("weekly")).toBe(false);
  });

  it("maps cycles to Creem billing periods", () => {
    expect(CYCLE_TO_CREEM_PERIOD).toEqual({
      month: "every-month",
      quarter: "every-three-months",
      year: "every-year",
    });
    expect(CYCLE_MONTHS).toEqual({ month: 1, quarter: 3, year: 12 });
  });

  it("returns the configured catalog price", () => {
    expect(catalogPriceCents("growth", "year")).toBe(114000);
  });
});
