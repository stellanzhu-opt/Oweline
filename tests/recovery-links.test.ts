import { describe, expect, it } from "vitest";
import { mayOpenRecoveryLink } from "@/lib/stripe/recovery-links";
import { normalizeMerchantLink } from "@/lib/stripe/merchant-recovery-links";

describe("merchant recovery destinations", () => {
  it("accepts Stripe public login pages and merchant HTTPS billing addresses", () => {
    expect(normalizeMerchantLink("https://billing.stripe.com/p/login/sample", "portal"))
      .toBe("https://billing.stripe.com/p/login/sample");
    expect(normalizeMerchantLink("https://billing.merchant.com/settings", "billing"))
      .toBe("https://billing.merchant.com/settings");
  });

  it.each([
    "https://billing.stripe.com.evil.com/p/login/sample",
    "https://billing.stripe.com@evil.com/p/login/sample",
    "https://billing.stripe.com/p/login/sample?token=exposed",
    "https://billing.stripe.com:8443/p/login/sample",
    "https://billing.stripe.com/p/login/sample#fragment",
  ])("rejects an unapproved Portal destination %s", (url) => {
    expect(normalizeMerchantLink(url, "portal")).toBeNull();
  });

  it.each(["http://merchant.com/", "https://127.0.0.1/", "https://service.local/"])(
    "rejects a nonpublic Billing destination %s", (url) => {
      expect(normalizeMerchantLink(url, "billing")).toBeNull();
    },
  );

  it("limits links to open positive balances with neither a dispute nor a pending promise", () => {
    const invoice = { status: "open", amountRemaining: 1200, disputeOpen: false, promisedPaymentDate: null };
    const now = new Date("2026-12-02T12:00:00Z");
    expect(mayOpenRecoveryLink(invoice, now)).toBe(true);
    expect(mayOpenRecoveryLink({ ...invoice, status: "void" }, now)).toBe(false);
    expect(mayOpenRecoveryLink({ ...invoice, amountRemaining: 0 }, now)).toBe(false);
    expect(mayOpenRecoveryLink({ ...invoice, disputeOpen: true }, now)).toBe(false);
    expect(mayOpenRecoveryLink({ ...invoice, promisedPaymentDate: new Date("2026-12-03") }, now)).toBe(false);
  });
});
