import { describe, expect, it } from "vitest";
import { isCronAuthorized, isProductionLikeRuntime } from "@/lib/cron-auth";

describe("cron authorization", () => {
  it("accepts only the exact bearer secret", () => {
    expect(isCronAuthorized("Bearer local-secret", "local-secret", true)).toBe(true);
    expect(isCronAuthorized("Bearer wrong", "local-secret", true)).toBe(false);
    expect(isCronAuthorized(null, "local-secret", true)).toBe(false);
  });

  it("fails closed in production-like runtimes without a secret", () => {
    expect(isCronAuthorized(undefined, undefined, true)).toBe(false);
    expect(isProductionLikeRuntime({ NODE_ENV: "production" })).toBe(true);
    expect(isProductionLikeRuntime({ STRIPE_MODE: "live" })).toBe(true);
  });

  it("keeps local mock development zero-config", () => {
    expect(isCronAuthorized(undefined, undefined, false)).toBe(true);
    expect(isProductionLikeRuntime({ NODE_ENV: "development", STRIPE_MODE: "mock" })).toBe(false);
  });
});
