import { describe, expect, it } from "vitest";
import {
  canAddStripeConnection,
  isProtectedAdminPlan,
  selectResourcesWithinPlan,
  upgradePlanForConnectionLimit,
} from "@/lib/plans/access-policy";

describe("plan access security policy", () => {
  it("protects the admin plan from checkout and webhook downgrades", () => {
    expect(isProtectedAdminPlan("admin")).toBe(true);
    expect(isProtectedAdminPlan("user")).toBe(false);
    expect(isProtectedAdminPlan(null)).toBe(false);
  });

  it("never suggests a plan that does not increase Stripe capacity", () => {
    expect(upgradePlanForConnectionLimit("starter", 1)).toBe("growth");
    expect(upgradePlanForConnectionLimit("growth", 3)).toBe("scale");
    expect(upgradePlanForConnectionLimit("trial", 3)).toBe("scale");
    expect(upgradePlanForConnectionLimit("scale", 10)).toBeNull();
    expect(upgradePlanForConnectionLimit("read_only", 0)).toBe("starter");
  });

  it("counts only a new Stripe account against the connection cap", () => {
    expect(canAddStripeConnection({ activeCount: 0, maxConnections: 1, existingAccount: false })).toBe(true);
    expect(canAddStripeConnection({ activeCount: 1, maxConnections: 1, existingAccount: false })).toBe(false);
    expect(canAddStripeConnection({ activeCount: 1, maxConnections: 1, existingAccount: true })).toBe(true);
    expect(canAddStripeConnection({ activeCount: 3, maxConnections: 3, existingAccount: false })).toBe(false);
  });

  it("keeps the default and oldest resources usable after a downgrade", () => {
    const resources = [
      { id: "new", isDefault: false, createdAt: new Date("2026-03-01T00:00:00Z") },
      { id: "default", isDefault: true, createdAt: new Date("2026-04-01T00:00:00Z") },
      { id: "old", isDefault: false, createdAt: new Date("2026-01-01T00:00:00Z") },
    ];
    expect(selectResourcesWithinPlan(resources, 1).map((resource) => resource.id)).toEqual(["default"]);
    expect(selectResourcesWithinPlan(resources, 2).map((resource) => resource.id)).toEqual(["default", "old"]);
  });
});
