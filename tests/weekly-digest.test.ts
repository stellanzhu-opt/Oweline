import { describe, expect, it, vi } from "vitest";
vi.mock("@/db", () => ({ db: { update: () => { throw new Error("Unexpected database access"); } } }));
import { bucketAging, formatDigestSummary, isDigestDue, runWeeklyDigestForOrg, type WeeklyDigest } from "@/lib/reports/weekly-digest";

const DAY = 86_400_000;
const now = new Date("2026-06-30T00:00:00.000Z");

const digest: WeeklyDigest = {
  periodStart: now, periodEnd: now,
  overdueTotalCents: 0, aging: { d0_30: 0, d31_60: 0, d61plus: 0 },
  newFailures: 0, resolvedFailures: 2, pendingApprovals: 0,
};

it("does not present legacy invoice totals as payments collected during the week", () => {
  const summary = formatDigestSummary({
    ...digest,
    health: { dueTasks: 2, promises: 3, exceptions: 4, syncIssues: 1, deliveryFailures: 5 },
  }, (cents) => `USD ${cents / 100}`);

  expect(summary).toContain("Payment ledger reporting is unavailable for this workspace.");
  expect(summary).not.toContain("Paid this week");
  expect(summary).toContain("Due tasks: 2 · active promises: 3 · affected invoices: 4");
  expect(summary).toContain("Stripe connections needing review: 1 · recent delivery failures: 5");
});

it("reports only amounts in the digest currency and labels incomplete ledger coverage", () => {
  const amounts = { external: 0, oweline: 0, manual: 0, noTouch: 0, refunds: 0, credits: 0, overpaid: 0, gap: 0, unknown: 0, entries: 1 };
  const summary = formatDigestSummary({
    ...digest,
    currency: "eur",
    paymentEvidence: {
      basis: "legacy", complete: false, balanced: true,
      from: "2026-06-23T00:00:00.000Z", to: now.toISOString(),
      ruleVersions: [1, 2],
      currencies: [{ ...amounts, currency: "usd", stripe: 1000 }, { ...amounts, currency: "eur", stripe: 275 }],
    },
  }, (cents) => `EUR ${cents / 100}`);
  expect(summary).toContain("2026-06-23 to 2026-06-30 UTC (end exclusive)");
  expect(summary).toContain("observed amounts only");
  expect(summary).toContain("Attribution rule versions: 1, 2");
  expect(summary).toContain("Stripe collected: EUR 2.75");
  expect(summary).not.toContain("EUR 10");
});

it("blocks manual digests before touching storage when business sending is disabled", async () => {
  const previous = process.env.BUSINESS_SEND_ENABLED;
  process.env.BUSINESS_SEND_ENABLED = "off";
  try {
    expect(await runWeeklyDigestForOrg({ id: "never-query", ownerUserId: "never-query", recoveryDigestEnabled: true, recoveryDigestLastSentAt: null }, now, { force: true })).toBe("skipped");
  } finally {
    if (previous === undefined) delete process.env.BUSINESS_SEND_ENABLED;
    else process.env.BUSINESS_SEND_ENABLED = previous;
  }
});

describe("isDigestDue", () => {
  it("is due when never sent", () => {
    expect(isDigestDue(null, now)).toBe(true);
  });
  it("is not due within 7 days", () => {
    expect(isDigestDue(new Date(now.getTime() - 6 * DAY), now)).toBe(false);
  });
  it("is due at exactly 7 days", () => {
    expect(isDigestDue(new Date(now.getTime() - 7 * DAY), now)).toBe(true);
  });
  it("honours a custom interval", () => {
    expect(isDigestDue(new Date(now.getTime() - 3 * DAY), now, 3)).toBe(true);
  });
});

describe("bucketAging", () => {
  it("splits overdue invoices into three buckets", () => {
    const result = bucketAging(now, [
      { dueDate: new Date(now.getTime() - 10 * DAY), amountRemaining: 1000 },
      { dueDate: new Date(now.getTime() - 45 * DAY), amountRemaining: 2000 },
      { dueDate: new Date(now.getTime() - 90 * DAY), amountRemaining: 3000 },
    ]);
    expect(result).toEqual({ totalCents: 6000, aging: { d0_30: 1000, d31_60: 2000, d61plus: 3000 } });
  });

  it("puts exactly 30 and 60 days in the lower buckets", () => {
    const result = bucketAging(now, [
      { dueDate: new Date(now.getTime() - 30 * DAY), amountRemaining: 100 },
      { dueDate: new Date(now.getTime() - 60 * DAY), amountRemaining: 200 },
    ]);
    expect(result.aging).toEqual({ d0_30: 100, d31_60: 200, d61plus: 0 });
  });

  it("handles an empty portfolio", () => {
    expect(bucketAging(now, [])).toEqual({ totalCents: 0, aging: { d0_30: 0, d31_60: 0, d61plus: 0 } });
  });
});
