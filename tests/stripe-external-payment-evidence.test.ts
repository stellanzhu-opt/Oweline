import type Stripe from "stripe";
import { afterEach, expect, it, vi } from "vitest";
import { toExternalPaymentCandidate } from "@/lib/stripe/external-payment-evidence";

afterEach(() => vi.unstubAllEnvs());

const base = {
  id: "inpay_abc",
  invoice: "in_ours",
  livemode: false,
  currency: "usd",
  status: "paid",
  amount_paid: 225,
  status_transitions: { paid_at: 1796700000 },
  payment: {
    type: "payment_record",
    payment_record: {
      livemode: false,
      processor_details: { type: "custom" },
      amount_refunded: { value: 0, currency: "usd" },
    },
  },
};

const candidate = (value: object) => toExternalPaymentCandidate(value as Stripe.InvoicePayment, "in_ours", "usd");

it("accepts a paid custom record and retains the exact allocated amount and date", () => {
  vi.stubEnv("STRIPE_EXPECT_LIVEMODE", "false");
  expect(candidate(base)).toEqual({
    id: "inpay_abc", currency: "usd", amount: 225, kind: "payment_record", paidAt: new Date(1796700000 * 1000),
  });
});

it("excludes mismatched invoice, currency, mode and non-paid amounts", () => {
  vi.stubEnv("STRIPE_EXPECT_LIVEMODE", "false");
  for (const mismatch of [{ invoice: "in_other" }, { currency: "jpy" }, { livemode: true },
    { status: "open" }, { amount_paid: null }, { amount_paid: 0 }, { status_transitions: {} }]) {
    expect(candidate({ ...base, ...mismatch })).toBeNull();
  }
});

it("does not qualify ambiguous, reversed or Stripe-native payments for external matching", () => {
  vi.stubEnv("STRIPE_EXPECT_LIVEMODE", "false");
  expect(candidate({ ...base, payment: { type: "payment_intent" } })?.kind).toBe("payment_intent");
  expect(candidate({ ...base, payment: { type: "payment_record", payment_record: "pmtrec_ref" } })?.kind).toBe("unknown");
  expect(candidate({ ...base, payment: { ...base.payment, payment_record: {
    ...base.payment.payment_record, amount_refunded: { value: 1, currency: "usd" },
  } } })?.kind).toBe("unknown");
});
