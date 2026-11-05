import { describe, expect, it } from "vitest";
import {
  canTransition,
  OPEN_REQUEST_STATUSES,
  TERMINAL_REQUEST_STATUSES,
  type ChangeStatus,
} from "@/lib/billing/change-requests";
import { pickActiveSegment, tierFromSegment, type EntitlementWindow } from "@/lib/billing/entitlements";
import { billingFlagAllows, billingFlagMode, type BillingFlag } from "@/lib/billing/flags";
import { TIERS } from "@/lib/plans/gating";

function windowOf(
  tier: string,
  from: string,
  until: string | null,
  source = "payment",
): EntitlementWindow {
  return {
    id: `${tier}-${from}`,
    tier,
    cycle: "quarter",
    validFrom: new Date(from),
    validUntil: until ? new Date(until) : null,
    source,
    reference: null,
  };
}

describe("change request state machine", () => {
  it("walks the upgrade path forward only", () => {
    expect(canTransition("confirmed", "awaiting_payment")).toBe(true);
    expect(canTransition("awaiting_payment", "applied")).toBe(true);
    // The payment evidence can arrive with the confirmation itself.
    expect(canTransition("confirmed", "applied")).toBe(true);
    expect(canTransition("confirmed", "scheduled")).toBe(true);
    expect(canTransition("awaiting_payment", "scheduled")).toBe(false);
  });

  it("walks the scheduled path forward only", () => {
    expect(canTransition("confirmed", "scheduled")).toBe(true);
    expect(canTransition("scheduled", "provider_prepared")).toBe(true);
    expect(canTransition("provider_prepared", "awaiting_recheckout")).toBe(true);
    expect(canTransition("awaiting_recheckout", "applied")).toBe(true);
    // The scheduled change applies once the customer has paid again.
    expect(canTransition("scheduled", "applied")).toBe(true);
    expect(canTransition("confirmed", "awaiting_recheckout")).toBe(false);
  });

  it("keeps a finished request finished", () => {
    for (const status of ["applied", "canceled", "failed"] as ChangeStatus[]) {
      expect(canTransition(status, "applied")).toBe(false);
      expect(canTransition(status, "awaiting_payment")).toBe(false);
    }
  });

  it("lets an unknown request be resolved by a human", () => {
    expect(canTransition("unknown", "needs_support")).toBe(true);
    expect(canTransition("unknown", "applied")).toBe(true);
    expect(canTransition("needs_support", "canceled")).toBe(true);
  });

  it("never lets a live request overlap with another live request", () => {
    expect(OPEN_REQUEST_STATUSES).not.toContain("applied");
    expect(OPEN_REQUEST_STATUSES).not.toContain("canceled");
    expect(OPEN_REQUEST_STATUSES).not.toContain("failed");
    // A stuck request must not block the customer forever.
    expect(OPEN_REQUEST_STATUSES).not.toContain("unknown");
    expect(OPEN_REQUEST_STATUSES).not.toContain("needs_support");
    expect(TERMINAL_REQUEST_STATUSES).toContain("needs_support");
  });
});

describe("entitlement windows", () => {
  it("picks the window that covers now", () => {
    const windows = [
      windowOf("starter", "2026-01-01T00:00:00Z", "2026-02-01T00:00:00Z"),
      windowOf("growth", "2026-02-01T00:00:00Z", "2026-05-01T00:00:00Z"),
    ];
    const active = pickActiveSegment(windows, new Date("2026-03-01T00:00:00Z"));
    expect(active?.tier).toBe("growth");
  });

  it("returns nothing once every window has closed", () => {
    const windows = [
      windowOf("growth", "2026-02-01T00:00:00Z", "2026-05-01T00:00:00Z"),
    ];
    expect(pickActiveSegment(windows, new Date("2026-06-01T00:00:00Z"))).toBeNull();
  });

  it("prefers the most recent window when two overlap", () => {
    const windows = [
      windowOf("starter", "2026-01-01T00:00:00Z", null),
      windowOf("growth", "2026-02-01T00:00:00Z", null),
    ];
    const active = pickActiveSegment(windows, new Date("2026-03-01T00:00:00Z"));
    expect(active?.tier).toBe("growth");
  });

  it("maps a window to the tier it grants", () => {
    expect(tierFromSegment(windowOf("growth", "2026-01-01T00:00:00Z", null)).id).toBe("growth");
    expect(tierFromSegment(windowOf("starter", "2026-01-01T00:00:00Z", null)).id).toBe("starter");
    expect(tierFromSegment(windowOf("trial", "2026-01-01T00:00:00Z", null, "trial")).id).toBe("trial");
    expect(tierFromSegment(windowOf("scale", "2026-01-01T00:00:00Z", null)).id).toBe("scale");
    expect(tierFromSegment(windowOf("nonsense", "2026-01-01T00:00:00Z", null)).id).toBe("read_only");
  });
});

describe("billing kill switches", () => {
  const flags: BillingFlag[] = [
    "self_serve_upgrade",
    "self_serve_downgrade",
    "self_serve_cycle_change",

  ];

  it("is disabled by default until Creem change semantics are verified", () => {
    for (const flag of flags) {
      expect(billingFlagMode(flag, {})).toBe("off");
      expect(billingFlagAllows(flag, "user-1", {})).toBe(false);
    }
  });

  it("can be explicitly enabled after verification", () => {
    expect(billingFlagMode("self_serve_upgrade", { BILLING_SELF_SERVE_UPGRADE: "on" })).toBe("on");
    expect(billingFlagAllows("self_serve_upgrade", "user-1", { BILLING_SELF_SERVE_UPGRADE: "true" })).toBe(true);
  });

  it("can be turned off for an emergency", () => {
    expect(billingFlagMode("self_serve_downgrade", { BILLING_SELF_SERVE_DOWNGRADE: "off" })).toBe("off");
    expect(billingFlagAllows("self_serve_downgrade", "user-1", { BILLING_SELF_SERVE_DOWNGRADE: "off" })).toBe(false);
    expect(billingFlagMode("self_serve_downgrade", { BILLING_SELF_SERVE_DOWNGRADE: "false" })).toBe("off");
  });

  it("can be limited to a beta list", () => {
    const env = { BILLING_SELF_SERVE_UPGRADE: "beta", BILLING_BETA_USERS: "user-1,user-2" };
    expect(billingFlagMode("self_serve_upgrade", env)).toBe("beta");
    expect(billingFlagAllows("self_serve_upgrade", "user-1", env)).toBe(true);
    expect(billingFlagAllows("self_serve_upgrade", "user-9", env)).toBe(false);
  });
});

describe("tier table used by the change flow", () => {
  it("keeps the published prices", () => {
    expect(TIERS.starter.priceUsd).toBe(49);
    expect(TIERS.growth.priceUsd).toBe(119);
    expect(TIERS.scale.priceUsd).toBeNull();
  });
});
