import { describe, expect, it } from "vitest";
import {
  allTransitions,
  changeDirection,
  planChangeDecision,
  sameSelection,
  selectionPriceCents,
} from "@/lib/billing/cycle-change";

const starterMonth = { tier: "starter", cycle: "month" } as const;
const starterQuarter = { tier: "starter", cycle: "quarter" } as const;
const starterYear = { tier: "starter", cycle: "year" } as const;
const growthMonth = { tier: "growth", cycle: "month" } as const;
const growthQuarter = { tier: "growth", cycle: "quarter" } as const;
const growthYear = { tier: "growth", cycle: "year" } as const;

/**
 * The decision matrix is the single source of truth for what a plan change
 * means. The UI and the server both read it, so a mismatch here is a
 * mismatch a customer can feel.
 */
describe("plan change matrix", () => {
  it("covers all 36 self-serve transitions", () => {
    const transitions = allTransitions();
    expect(transitions).toHaveLength(36);
    const keys = new Set(
      transitions.map((t) => `${t.from.tier}:${t.from.cycle}->${t.to.tier}:${t.to.cycle}`),
    );
    expect(keys.size).toBe(36);
  });

  it("splits into 6 no-ops, 3 upgrades, 3 downgrades and 24 cycle changes", () => {
    const counts: Record<string, number> = { none: 0, upgrade: 0, downgrade: 0, cycle_change: 0 };
    for (const transition of allTransitions()) {
      counts[transition.decision.direction] += 1;
    }
    expect(counts).toEqual({ none: 6, upgrade: 3, downgrade: 3, cycle_change: 24 });
  });

  it("charges only a same-cycle upgrade, and only after payment", () => {
    const decision = planChangeDecision(starterQuarter, growthQuarter);
    expect(decision.direction).toBe("upgrade");
    expect(decision.effectiveAt).toBe("immediate_after_payment");
    expect(decision.chargesToday).toBe(true);
    expect(decision.requiresRecheckout).toBe(false);
    expect(decision.requiresResourceSelection).toBe(false);
  });

  it("defers every downgrade to the end of the paid period", () => {
    const decision = planChangeDecision(growthQuarter, starterQuarter);
    expect(decision.direction).toBe("downgrade");
    expect(decision.effectiveAt).toBe("period_end");
    expect(decision.chargesToday).toBe(false);
    expect(decision.requiresRecheckout).toBe(true);
    expect(decision.requiresResourceSelection).toBe(true);
  });

  it("treats a cycle change as a period-end change, whatever the tier does", () => {
    for (const [from, to] of [
      [starterMonth, starterQuarter],
      [starterYear, starterMonth],
      [growthYear, growthMonth],
      [starterMonth, growthQuarter],
      [growthYear, starterMonth],
    ] as const) {
      const decision = planChangeDecision(from, to);
      expect(decision.direction).toBe("cycle_change");
      expect(decision.effectiveAt).toBe("period_end");
      expect(decision.chargesToday).toBe(false);
      expect(decision.requiresRecheckout).toBe(true);
    }
  });

  it("never charges for a no-op", () => {
    const decision = planChangeDecision(growthQuarter, growthQuarter);
    expect(decision.direction).toBe("none");
    expect(decision.chargesToday).toBe(false);
    expect(decision.effectiveAt).toBe("period_end");
  });

  it("detects a no-op", () => {
    expect(sameSelection(growthQuarter, growthQuarter)).toBe(true);
    expect(changeDirection(growthQuarter, growthQuarter)).toBe("none");
  });

  it("reads the catalog price for every combination", () => {
    expect(selectionPriceCents(starterMonth)).toBe(4900);
    expect(selectionPriceCents(starterQuarter)).toBe(13200);
    expect(selectionPriceCents(starterYear)).toBe(46800);
    expect(selectionPriceCents(growthMonth)).toBe(11900);
    expect(selectionPriceCents(growthQuarter)).toBe(32100);
    expect(selectionPriceCents(growthYear)).toBe(114000);
  });
});
