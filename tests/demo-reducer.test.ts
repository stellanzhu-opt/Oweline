import { describe, expect, it } from "vitest";
import { demoReducer, initialDemoState } from "@/components/marketing/demo/demo-reducer";

describe("marketing demo reducer", () => {
  it("switches scenarios without changing recovery KPIs", () => {
    const next = demoReducer(initialDemoState, { type: "SET_SCENARIO", scenario: "approval" });
    expect(next.scenario).toBe("approval");
    expect(next.recoveredCents).toBe(initialDemoState.recoveredCents);
  });

  it("approves once and updates recovery once", () => {
    const action = { type: "APPROVE" as const, id: "inv_acme", amountCents: 84_000, email: "finance@acme.example", message: "queued" };
    const once = demoReducer(initialDemoState, action);
    const twice = demoReducer(once, action);
    expect(once.recoveredCents).toBe(initialDemoState.recoveredCents + 84_000);
    expect(twice.recoveredCents).toBe(once.recoveredCents);
    expect(once.approvedIds).toEqual(["inv_acme"]);
    expect(once.toast).toBe("queued");
  });

  it("skips without changing recovered amount and can switch cadence category", () => {
    const skipped = demoReducer(initialDemoState, { type: "SKIP", id: "inv_acme", message: "skipped" });
    expect(skipped.recoveredCents).toBe(initialDemoState.recoveredCents);
    expect(skipped.skippedIds).toContain("inv_acme");
    const changed = demoReducer(skipped, { type: "SET_CATEGORY", category: "expired" });
    expect(changed.category).toBe("expired");
  });
});
