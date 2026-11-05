import { describe, expect, it } from "vitest";
import { canDelegateCategory, DELEGATION_MIN_RECOVERED, DELEGATION_MIN_SENT } from "@/lib/plans/delegation";
import { DEFAULT_RULE_TEMPLATES } from "@/lib/dunning/rules";

describe("approval-first defaults", () => {
  it("requires human approval for every seeded rule", () => {
    expect(DEFAULT_RULE_TEMPLATES.length).toBeGreaterThan(0);
    expect(DEFAULT_RULE_TEMPLATES.every((rule) => rule.requireApproval)).toBe(true);
  });
});

describe("gradual delegation evidence", () => {
  it("requires both a send history and an attributed recovery", () => {
    expect(canDelegateCategory(DELEGATION_MIN_SENT - 1, DELEGATION_MIN_RECOVERED)).toBe(false);
    expect(canDelegateCategory(DELEGATION_MIN_SENT, DELEGATION_MIN_RECOVERED - 1)).toBe(false);
    expect(canDelegateCategory(DELEGATION_MIN_SENT, DELEGATION_MIN_RECOVERED)).toBe(true);
  });
});
