import { describe, expect, it } from "vitest";
import { allowedChangeDirections, changeDirectionAllowed } from "@/lib/billing/change-permissions";

const env = (overrides: Record<string, string>) => ({
  BILLING_SELF_SERVE_UPGRADE: "off",
  BILLING_SELF_SERVE_DOWNGRADE: "off",
  BILLING_SELF_SERVE_CYCLE_CHANGE: "off",
  BILLING_BETA_USERS: "",
  ...overrides,
});

describe("changeDirectionAllowed", () => {
  it("allows only the directions that are on", () => {
    expect(changeDirectionAllowed("upgrade", "u1", env({ BILLING_SELF_SERVE_UPGRADE: "on" }))).toBe(true);
    expect(changeDirectionAllowed("downgrade", "u1", env({ BILLING_SELF_SERVE_UPGRADE: "on" }))).toBe(false);
    expect(changeDirectionAllowed("cycle_change", "u1", env({ BILLING_SELF_SERVE_CYCLE_CHANGE: "on" }))).toBe(true);
  });

  it("never allows none or refund", () => {
    for (const direction of ["none", "refund"] as const) {
      expect(changeDirectionAllowed(direction, "u1", env({}))).toBe(false);
    }
  });

  it("lets beta users through and blocks everyone else", () => {
    const betaEnv = env({ BILLING_SELF_SERVE_DOWNGRADE: "beta", BILLING_BETA_USERS: "u1,u2" });
    expect(changeDirectionAllowed("downgrade", "u1", betaEnv)).toBe(true);
    expect(changeDirectionAllowed("downgrade", "u2", betaEnv)).toBe(true);
    expect(changeDirectionAllowed("downgrade", "u3", betaEnv)).toBe(false);
    expect(changeDirectionAllowed("upgrade", "u1", betaEnv)).toBe(false);
  });

  it("lists the enabled directions in a stable order", () => {
    expect(allowedChangeDirections("u1", env({ BILLING_SELF_SERVE_UPGRADE: "on" }))).toEqual(["upgrade"]);
    expect(allowedChangeDirections("u1", env({}))).toEqual([]);
    expect(
      allowedChangeDirections("u1", env({
        BILLING_SELF_SERVE_UPGRADE: "on",
        BILLING_SELF_SERVE_DOWNGRADE: "on",
        BILLING_SELF_SERVE_CYCLE_CHANGE: "on",
      })),
    ).toEqual(["upgrade", "downgrade", "cycle_change"]);
  });
});