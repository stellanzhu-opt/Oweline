import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { invoicePaymentContext, disputeInvoiceId } from "@/lib/stripe/payment-context";

describe("Stripe payment object traversal", () => {
  it("reads decline from the invoice PaymentIntent and disputed from its charge", async () => {
    const client = {
      invoicePayments: { list: vi.fn(async function* () { yield { payment: { payment_intent: "pi_1" } }; }) },
      paymentIntents: { retrieve: vi.fn(async () => ({ last_payment_error: { decline_code: "expired_card" }, latest_charge: { disputed: true } })) },
    };
    expect(await invoicePaymentContext(client as unknown as Stripe, "in_1", {})).toEqual({ declineCode: "expired_card", disputeOpen: true });
  });
  it("resolves a genuine dispute payment_intent via invoice_payments", async () => {
    const client = { invoicePayments: { list: vi.fn(async function* () { yield { invoice: "in_1" }; }) } };
    expect(await disputeInvoiceId(client as unknown as Stripe, { charge: "ch_1", payment_intent: "pi_1" }, {})).toBe("in_1");
    expect(client.invoicePayments.list).toHaveBeenCalledWith(expect.objectContaining({ payment: { type: "payment_intent", payment_intent: "pi_1" } }), {});
  });
});
