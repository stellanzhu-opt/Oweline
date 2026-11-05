import { describe, expect, it } from "vitest";
import { selectConditionedRules, selectRulesToDisable, type RuleLike } from "@/lib/plans/rule-cap";

const rule = (id: string, category: string, offsetDays: number, extra: Partial<RuleLike> = {}): RuleLike => ({
  id, category, offsetDays, enabled: true, ...extra,
});

describe("selectRulesToDisable", () => {
  it("keeps the closest-to-day-0 rules per category", () => {
    const rules = [rule("a","soft",0), rule("b","soft",3), rule("c","soft",7), rule("d","soft",14), rule("e","soft",30)];
    expect(selectRulesToDisable(rules, 2).map((r) => r.id)).toEqual(["c","d","e"]);
  });
  it("applies the cap per category", () => {
    const rules = [rule("a","soft",0), rule("b","soft",7), rule("c","soft",14), rule("d","hard",0), rule("e","hard",7), rule("f","hard",14)];
    expect(selectRulesToDisable(rules, 2).map((r) => r.id).sort()).toEqual(["c","f"]);
  });
  it("skips already-disabled rules", () => {
    expect(selectRulesToDisable([rule("a","soft",0), rule("b","soft",7,{enabled:false}), rule("c","soft",14)], 1).map((r) => r.id)).toEqual(["c"]);
  });
  it("is a no-op for unlimited caps", () => {
    expect(selectRulesToDisable([rule("a","soft",0)], Number.POSITIVE_INFINITY)).toEqual([]);
  });
  it("is stable on ties", () => {
    expect(selectRulesToDisable([rule("z","soft",0), rule("a","soft",0), rule("m","soft",0)], 2).map((r) => r.id)).toEqual(["z"]);
  });
});

describe("selectConditionedRules", () => {
  it("finds every conditioned rule", () => {
    const rules = [
      rule("plain","soft",0),
      rule("amount","soft",3,{minAmountCents:1000}),
      rule("scope","soft",7,{customerScope:"new"}),
      rule("meta","soft",14,{metadataKey:"plan",metadataValue:"pro"}),
    ];
    expect(selectConditionedRules(rules).map((r) => r.id)).toEqual(["amount","scope","meta"]);
  });
  it("treats default scope as unconditional", () => {
    expect(selectConditionedRules([rule("plain","soft",0,{customerScope:"any"})])).toEqual([]);
  });
});
