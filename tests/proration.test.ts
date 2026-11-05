import { describe, expect, it } from "vitest";
import {
  formatUsd,
  prorate,
  proratedMonthlyIncrement,
  roundDiv,
  utcMonthProration,
  wholeDaysBetween,
} from "@/lib/billing/proration";

const DAY = 86_400_000;

describe("proration", () => {
  it("prices the quarterly example from the research report: $61.63", () => {
    // 2026-08-01 to 2026-11-01 is 92 days; the upgrade happens 30 days before
    // the end of the term.
    const breakdown = prorate({
      oldPriceCents: 13200,
      newPriceCents: 32100,
      periodStart: new Date("2026-08-01T00:00:00Z"),
      periodEnd: new Date("2026-11-01T00:00:00Z"),
      now: new Date("2026-10-02T00:00:00Z"),
    });
    expect(breakdown.totalDays).toBe(92);
    expect(breakdown.remainingDays).toBe(30);
    expect(breakdown.creditCents).toBe(4304);
    expect(breakdown.chargeCents).toBe(10467);
    expect(breakdown.netCents).toBe(6163);
    expect(formatUsd(breakdown.netCents)).toBe("$61.63");
  });

  it("prices the annual example: $55.23", () => {
    const breakdown = prorate({
      oldPriceCents: 46800,
      newPriceCents: 114000,
      periodStart: new Date("2026-01-01T00:00:00Z"),
      periodEnd: new Date("2027-01-01T00:00:00Z"),
      now: new Date("2026-12-02T00:00:00Z"),
    });
    expect(breakdown.totalDays).toBe(365);
    expect(breakdown.remainingDays).toBe(30);
    expect(breakdown.netCents).toBe(5523);
    expect(formatUsd(breakdown.netCents)).toBe("$55.23");
  });

  it("prices the monthly example: $35.00", () => {
    const breakdown = prorate({
      oldPriceCents: 4900,
      newPriceCents: 11900,
      periodStart: new Date("2026-10-01T00:00:00Z"),
      periodEnd: new Date("2026-10-31T00:00:00Z"),
      now: new Date("2026-10-16T00:00:00Z"),
    });
    expect(breakdown.totalDays).toBe(30);
    expect(breakdown.remainingDays).toBe(15);
    expect(breakdown.netCents).toBe(3500);
    expect(formatUsd(breakdown.netCents)).toBe("$35.00");
  });

  it("charges nothing when the term has already ended", () => {
    const breakdown = prorate({
      oldPriceCents: 13200,
      newPriceCents: 32100,
      periodStart: new Date("2026-08-01T00:00:00Z"),
      periodEnd: new Date("2026-11-01T00:00:00Z"),
      now: new Date("2026-11-02T00:00:00Z"),
    });
    expect(breakdown.remainingDays).toBe(0);
    expect(breakdown.creditCents).toBe(0);
    expect(breakdown.chargeCents).toBe(0);
    expect(breakdown.netCents).toBe(0);
  });

  it("survives a leap year without drifting a cent", () => {
    const breakdown = prorate({
      oldPriceCents: 46800,
      newPriceCents: 114000,
      periodStart: new Date("2028-01-01T00:00:00Z"),
      periodEnd: new Date("2029-01-01T00:00:00Z"),
      now: new Date("2028-12-02T00:00:00Z"),
    });
    expect(breakdown.totalDays).toBe(366);
    expect(breakdown.remainingDays).toBe(30);
    expect(Number.isInteger(breakdown.netCents)).toBe(true);
    // 366 days in the term, so the same 30 days are worth slightly less.
    expect(breakdown.netCents).toBe(5508);
  });

  it("keeps a month boundary exact", () => {
    const breakdown = prorate({
      oldPriceCents: 4900,
      newPriceCents: 11900,
      periodStart: new Date("2026-10-01T00:00:00Z"),
      periodEnd: new Date("2026-11-01T00:00:00Z"),
      now: new Date("2026-10-31T00:00:00Z"),
    });
    // October has 31 days, so one remaining day is worth 1/31 of the tier.
    expect(breakdown.totalDays).toBe(31);
    expect(breakdown.remainingDays).toBe(1);
    expect(breakdown.netCents).toBe(226);
  });
});

describe("integer money", () => {
  it("rounds half up", () => {
    expect(roundDiv(1, 2)).toBe(1);
    expect(roundDiv(3, 2)).toBe(2);
    expect(roundDiv(0, 7)).toBe(0);
    expect(roundDiv(10, 0)).toBe(0);
  });

  it("never returns a fractional cent", () => {
    for (let numerator = 0; numerator < 500; numerator += 7) {
      expect(Number.isInteger(roundDiv(numerator, 92))).toBe(true);
    }
  });
});

describe("whole days", () => {
  it("counts a partial day as a whole day", () => {
    expect(wholeDaysBetween(new Date("2026-01-01T00:00:00Z"), new Date("2026-01-01T00:00:01Z"))).toBe(1);
    expect(wholeDaysBetween(new Date("2026-01-02T00:00:00Z"), new Date("2026-01-01T00:00:00Z"))).toBe(0);
    expect(wholeDaysBetween(new Date("2026-01-01T00:00:00Z"), new Date("2026-01-31T00:00:00Z"))).toBe(30);
  });
});

describe("monthly increment on upgrade", () => {
  it("gives the whole month when the upgrade happens on the first day", () => {
    const now = new Date("2026-11-01T00:00:00Z");
    expect(proratedMonthlyIncrement(1000, 5000, now)).toBe(4000);
  });

  it("gives one day of extra allowance on the last day of the month", () => {
    // One whole day is left, so one day of the extra tier is granted - never
    // the whole month's difference.
    const now = new Date("2026-11-30T12:00:00Z");
    const increment = proratedMonthlyIncrement(1000, 5000, now);
    expect(increment).toBe(133);
    expect(increment).toBeLessThan(4000);
  });

  it("gives roughly half in the middle of a 30 day month", () => {
    const now = new Date("2026-11-16T00:00:00Z");
    const increment = proratedMonthlyIncrement(1000, 5000, now);
    expect(increment).toBeGreaterThan(1800);
    expect(increment).toBeLessThan(2200);
  });

  it("never gives more than the difference between the two tiers", () => {
    const now = new Date("2026-11-01T00:00:00Z");
    expect(proratedMonthlyIncrement(5000, 1000, now)).toBe(0);
  });

  it("counts UTC days, not local ones", () => {
    const { daysLeft, daysInMonth } = utcMonthProration(new Date("2026-11-30T23:00:00Z"));
    expect(daysInMonth).toBe(30);
    expect(daysLeft).toBe(1);
  });
});

export { DAY };
