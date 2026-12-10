import { describe, expect, it } from "vitest";
import { diagnoseStripeInvoice } from "@/lib/stripe/diagnosis";

const now = new Date("2026-12-02T12:00:00Z");
const open = { status: "open", amountRemaining: 400, now };
const context = { paymentContextStatus: "complete", disputeState: "closed", collectionMethod: "charge_automatically" };

describe("Stripe invoice diagnoses", () => {
  it("prioritizes terminal state, dispute and active promises", () => {
    expect(diagnoseStripeInvoice({ ...open, status: "paid" }).kind).toBe("skip");
    expect(diagnoseStripeInvoice({ ...open, amountRemaining: 0 }).kind).toBe("skip");
    expect(diagnoseStripeInvoice({ ...open, disputeOpen: true }).kind).toBe("hold");
    expect(diagnoseStripeInvoice({ ...open, promisedPaymentDate: new Date(now.getTime() + 1000) }).kind).toBe("hold");
  });

  it("does not treat unknown or generic error codes as soft failures", () => {
    expect(diagnoseStripeInvoice({ ...open, stripePaymentContext: { ...context, declineCode: "unrecognized" } }))
      .toMatchObject({ kind: "manual_review", category: "unknown" });
    expect(diagnoseStripeInvoice({ ...open, stripePaymentContext: { ...context, failureCode: "card_declined" } }))
      .toMatchObject({ kind: "manual_review", category: "unknown" });
    expect(diagnoseStripeInvoice({ ...open, legacyFailure: { declineCode: "unrecognized", failureCategory: "soft" } }).kind)
      .toBe("manual_review");
  });

  it("waits only for supported retries and respects hard failures and issuer advice", () => {
    const retry = {
      ...context, declineCode: "insufficient_funds", attemptCount: 1,
      hasPaymentMethod: true, paymentMethodType: "card", paymentMethodCountry: "US",
      paymentIntentStatus: "requires_payment_method", nextPaymentAttempt: now.getTime() / 1000 + 60,
    };
    expect(diagnoseStripeInvoice({ ...open, stripePaymentContext: retry }).kind).toBe("wait_retry");
    expect(diagnoseStripeInvoice({ ...open, stripePaymentContext: { ...retry, networkAdviceCode: "9999" } }).kind)
      .toBe("manual_review");
    expect(diagnoseStripeInvoice({ ...open, stripePaymentContext: { ...retry, adviceCode: "do_not_try_again" } }).kind)
      .toBe("update_payment_method");
    for (const declineCode of ["lost_card", "card_lost"]) {
      expect(diagnoseStripeInvoice({ ...open, stripePaymentContext: { ...retry, declineCode } }))
        .toMatchObject({ kind: "update_payment_method", category: "hard" });
    }
    expect(diagnoseStripeInvoice({ ...open, stripePaymentContext: { ...retry, attemptCount: 0 } }).kind)
      .not.toBe("wait_retry");
  });

  it("separates authentication, missing evidence and ordinary open balances", () => {
    expect(diagnoseStripeInvoice({ ...open, stripePaymentContext: { ...context, paymentIntentStatus: "requires_action" } }).kind)
      .toBe("authenticate");
    expect(diagnoseStripeInvoice({ ...open, stripePaymentContext: { ...context, failureCode: "authentication_required" } }).kind)
      .toBe("authenticate");
    expect(diagnoseStripeInvoice({ ...open, stripePaymentContext: { ...context, paymentContextStatus: "permission_limited" } }).kind)
      .toBe("hold");
    expect(diagnoseStripeInvoice({ ...open, stripePaymentContext: { ...context, failureWithoutDetails: true } }).kind)
      .toBe("manual_review");
    expect(diagnoseStripeInvoice({ ...open, stripePaymentContext: { ...context, collectionMethod: "send_invoice" } }).kind)
      .toBe("payment_reminder");
  });
});
