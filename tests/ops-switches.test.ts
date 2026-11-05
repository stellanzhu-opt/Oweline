import { describe, expect, it } from "vitest";
import {
  BUSINESS_SENDING_DISABLED,
  businessSendEnabled,
  checkoutAllowedForUser,
  publicCheckoutEnabled,
} from "@/lib/ops-switches";

describe("public checkout switch", () => {
  it("defaults off in production and on outside production", () => {
    expect(publicCheckoutEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(publicCheckoutEnabled({ NODE_ENV: "development" })).toBe(true);
  });

  it("accepts explicit on/off values", () => {
    expect(publicCheckoutEnabled({ NODE_ENV: "production", PUBLIC_CHECKOUT_ENABLED: "true" })).toBe(true);
    expect(publicCheckoutEnabled({ NODE_ENV: "development", PUBLIC_CHECKOUT_ENABLED: "false" })).toBe(false);
  });

  it("allows only explicitly listed internal testers while public checkout is off", () => {
    const env = { NODE_ENV: "production", BILLING_BETA_USERS: "u1,u2" };
    expect(checkoutAllowedForUser({ id: "u1" }, env)).toBe(true);
    expect(checkoutAllowedForUser({ id: "u3" }, env)).toBe(false);
    expect(checkoutAllowedForUser({ id: "u1", role: "admin" }, env)).toBe(false);
  });
});

describe("business send switch", () => {
  it("defaults off in production and on outside production", () => {
    expect(businessSendEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(businessSendEnabled({ NODE_ENV: "development" })).toBe(true);
  });

  it("can be explicitly enabled after review", () => {
    expect(businessSendEnabled({ NODE_ENV: "production", BUSINESS_SEND_ENABLED: "true" })).toBe(true);
    expect(BUSINESS_SENDING_DISABLED).toBe("business_sending_disabled");
  });
});
