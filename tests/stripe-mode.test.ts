import { describe, expect, it } from "vitest";
import {
  expectedStripeLivemode,
  isDemoLoginAllowed,
  isLocalMockDeveloperMode,
  isMockStripeMode,
  stripeLivemodeMatches,
} from "@/lib/stripe/mode";
import { providerKindForConnection } from "@/lib/stripe/provider";
import { mockAccountIdForOrg } from "@/lib/stripe/mock";

describe("Stripe runtime modes", () => {
  it("allows demo login and developer tools only in local mock mode", () => {
    expect(isMockStripeMode("mock")).toBe(true);
    expect(isDemoLoginAllowed("mock", "development")).toBe(true);
    expect(isLocalMockDeveloperMode("mock", "test")).toBe(true);
  });

  it("rejects demo login and developer tools in live mode", () => {
    expect(isDemoLoginAllowed("live", "development")).toBe(false);
    expect(isLocalMockDeveloperMode("live", "development")).toBe(false);
  });

  it("rejects local-only capabilities in production even when mock is configured", () => {
    expect(isDemoLoginAllowed("mock", "production")).toBe(false);
    expect(isLocalMockDeveloperMode("mock", "production")).toBe(false);
    expect(isDemoLoginAllowed(undefined, "production")).toBe(false);
  });

  it("compares webhook livemode with the configured environment expectation", () => {
    expect(expectedStripeLivemode(undefined, "development")).toBe(false);
    expect(expectedStripeLivemode(undefined, "production")).toBe(true);
    expect(stripeLivemodeMatches(false, undefined, "development")).toBe(true);
    expect(stripeLivemodeMatches(true, "false", "production")).toBe(false);
    expect(stripeLivemodeMatches(true, "true", "development")).toBe(true);
  });
});

describe("per-connection Stripe routing", () => {
  it("routes BYO restricted keys to the real Stripe provider even in mock mode", () => {
    expect(
      providerKindForConnection({ scope: "restricted_key:invoices_read" }),
    ).toBe("live");
  });

  it("keeps non-BYO connections on the configured global provider", () => {
    expect(providerKindForConnection({ scope: "read_only" })).toBe(
      isMockStripeMode(process.env.STRIPE_MODE) ? "mock" : "live",
    );
  });

  it("generates a deterministic mock account id unique to each organization", () => {
    const first = mockAccountIdForOrg("11111111-1111-4111-8111-111111111111");
    const same = mockAccountIdForOrg("11111111-1111-4111-8111-111111111111");
    const other = mockAccountIdForOrg("22222222-2222-4222-8222-222222222222");

    expect(first).toBe(same);
    expect(first).not.toBe(other);
    expect(first).not.toBe("acct_1DemoMerchant");
  });
});
