import { describe, expect, it } from "vitest";
import {
  NO_CONDITIONS,
  hasRuleConditions,
  ruleMatchesInvoice,
  validateRuleConditions,
} from "@/lib/dunning/segments";

const base = {
  amountTotalCents: 100_000,
  currency: "usd",
  isNewCustomer: false,
  customerMetadata: { plan: "enterprise", region: "us" },
};

const rule = (overrides: Partial<typeof NO_CONDITIONS> = {}) => ({ ...NO_CONDITIONS, ...overrides });

describe("hasRuleConditions", () => {
  it("treats the default rule as unconditional", () => {
    expect(hasRuleConditions(rule())).toBe(false);
  });

  it("detects each condition kind", () => {
    expect(hasRuleConditions(rule({ minAmountCents: 1000 }))).toBe(true);
    expect(hasRuleConditions(rule({ customerScope: "new" }))).toBe(true);
    expect(hasRuleConditions(rule({ metadataKey: "plan", metadataValue: "enterprise" }))).toBe(true);
  });
});

describe("ruleMatchesInvoice", () => {
  it("always matches when unconditional", () => {
    expect(ruleMatchesInvoice({ rule: rule(), ...base })).toBe(true);
  });

  it("honours an inclusive minimum", () => {
    expect(ruleMatchesInvoice({ rule: rule({ minAmountCents: 100_000 }), ...base })).toBe(true);
    expect(ruleMatchesInvoice({ rule: rule({ minAmountCents: 100_001 }), ...base })).toBe(false);
  });

  it("honours an inclusive maximum", () => {
    expect(ruleMatchesInvoice({ rule: rule({ maxAmountCents: 100_000 }), ...base })).toBe(true);
    expect(ruleMatchesInvoice({ rule: rule({ maxAmountCents: 99_999 }), ...base })).toBe(false);
  });

  it("supports a bounded range", () => {
    const bounded = rule({ minAmountCents: 50_000, maxAmountCents: 150_000 });
    expect(ruleMatchesInvoice({ rule: bounded, ...base })).toBe(true);
    expect(ruleMatchesInvoice({ rule: bounded, ...base, amountTotalCents: 200_000 })).toBe(false);
  });

  it("never applies amount bounds to non-USD invoices", () => {
    expect(ruleMatchesInvoice({ rule: rule({ minAmountCents: 1 }), ...base, currency: "eur" })).toBe(false);
  });

  it("distinguishes new from existing customers", () => {
    expect(ruleMatchesInvoice({ rule: rule({ customerScope: "new" }), ...base, isNewCustomer: true })).toBe(true);
    expect(ruleMatchesInvoice({ rule: rule({ customerScope: "new" }), ...base, isNewCustomer: false })).toBe(false);
    expect(ruleMatchesInvoice({ rule: rule({ customerScope: "existing" }), ...base, isNewCustomer: true })).toBe(false);
    expect(ruleMatchesInvoice({ rule: rule({ customerScope: "existing" }), ...base, isNewCustomer: false })).toBe(true);
  });

  it("matches Stripe customer metadata exactly", () => {
    const tagged = rule({ metadataKey: "plan", metadataValue: "enterprise" });
    expect(ruleMatchesInvoice({ rule: tagged, ...base })).toBe(true);
    expect(ruleMatchesInvoice({ rule: { ...tagged, metadataValue: "starter" }, ...base })).toBe(false);
    expect(ruleMatchesInvoice({ rule: tagged, ...base, customerMetadata: {} })).toBe(false);
  });

  it("treats a metadata key without a value as an existence check", () => {
    const tagged = rule({ metadataKey: "region", metadataValue: "" });
    expect(ruleMatchesInvoice({ rule: tagged, ...base })).toBe(true);
    expect(ruleMatchesInvoice({ rule: tagged, ...base, customerMetadata: {} })).toBe(false);
  });

  it("requires every configured condition to pass", () => {
    const strict = rule({ minAmountCents: 50_000, customerScope: "existing", metadataKey: "plan", metadataValue: "enterprise" });
    expect(ruleMatchesInvoice({ rule: strict, ...base })).toBe(true);
    expect(ruleMatchesInvoice({ rule: strict, ...base, amountTotalCents: 10_000 })).toBe(false);
  });
});

describe("validateRuleConditions", () => {
  const valid = { minAmountCents: null, maxAmountCents: null, customerScope: "any", metadataKey: null, metadataValue: null };

  it("accepts the empty shape", () => {
    expect(validateRuleConditions(valid)).toEqual({ ok: true });
  });

  it("rejects an inverted range", () => {
    expect(validateRuleConditions({ ...valid, minAmountCents: 2000, maxAmountCents: 1000 })).toMatchObject({ ok: false, reason: "invalid_range" });
  });

  it("rejects negative amounts", () => {
    expect(validateRuleConditions({ ...valid, minAmountCents: -1 })).toMatchObject({ ok: false, reason: "invalid_amount" });
  });

  it("rejects unknown scopes", () => {
    expect(validateRuleConditions({ ...valid, customerScope: "vip" })).toMatchObject({ ok: false, reason: "invalid_scope" });
  });

  it("rejects a metadata key without a value", () => {
    expect(validateRuleConditions({ ...valid, metadataKey: "plan" })).toMatchObject({ ok: false, reason: "incomplete_metadata" });
  });

  it("accepts a complete metadata pair", () => {
    expect(validateRuleConditions({ ...valid, metadataKey: "plan", metadataValue: "enterprise" })).toEqual({ ok: true });
  });
});
