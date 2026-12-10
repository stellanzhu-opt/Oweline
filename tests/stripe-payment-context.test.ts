import { describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { invoicePaymentContext, disputeInvoiceId } from "@/lib/stripe/payment-context";

describe("Stripe payment object traversal", () => {
  it("reads decline from the invoice PaymentIntent and disputed from its charge", async () => {
    const client = {
      invoicePayments: { list: vi.fn(async function* () { yield { payment: { payment_intent: "pi_1" } }; }) },
      paymentIntents: { retrieve: vi.fn(async () => ({
        last_payment_error: { decline_code: "expired_card", code: "card_declined", advice_code: "do_not_try_again" },
        status: "requires_payment_method", latest_charge: { id: "ch_1", disputed: true, outcome: { network_advice_code: "03" } },
      })) },
      disputes: { list: vi.fn(async function* () { yield { status: "needs_response" }; }) },
    };
    expect(await invoicePaymentContext(client as unknown as Stripe, "in_1", {})).toEqual({
      declineCode: "expired_card", failureCode: "card_declined",
      adviceCode: "do_not_try_again", networkAdviceCode: "03",
      paymentIntentStatus: "requires_payment_method", disputeOpen: true,
    });
  });
  it("does not use an error code as a decline code or treat closed disputes as open", async () => {
    const client = {
      invoicePayments: { list: vi.fn(async function* () { yield { payment: { payment_intent: "pi_2" } }; }) },
      paymentIntents: { retrieve: vi.fn(async () => ({
        last_payment_error: { code: "authentication_required" },
        status: "requires_action", latest_charge: { id: "ch_2", disputed: true },
      })) },
      disputes: { list: vi.fn(async function* () { yield { status: "won" }; yield { status: "lost" }; }) },
    };
    expect(await invoicePaymentContext(client as unknown as Stripe, "in_2", {})).toEqual({
      declineCode: null, failureCode: "authentication_required",
      adviceCode: null, networkAdviceCode: null,
      paymentIntentStatus: "requires_action", disputeOpen: false,
    });
  });
  it("resolves a genuine dispute payment_intent via invoice_payments", async () => {
    const client = { invoicePayments: { list: vi.fn(async function* () { yield { invoice: "in_1" }; }) } };
    expect(await disputeInvoiceId(client as unknown as Stripe, { charge: "ch_1", payment_intent: "pi_1" }, {})).toBe("in_1");
    expect(client.invoicePayments.list).toHaveBeenCalledWith(expect.objectContaining({ payment: { type: "payment_intent", payment_intent: "pi_1" } }), {});
  });

  it("uses the active payment diagnostics and still checks older payment disputes", async () => {
    const client = {
      invoicePayments: { list: vi.fn(async function* () {
        yield { status: "paid", created: 1, payment: { payment_intent: "pi_paid" } };
        yield { status: "open", is_default: true, created: 2, payment: { payment_intent: "pi_open" } };
      }) },
      paymentIntents: { retrieve: vi.fn(async (id: string) => id === "pi_paid"
        ? { status: "succeeded", latest_charge: { id: "ch_paid", disputed: true } }
        : { status: "requires_action", latest_charge: null, last_payment_error: { code: "authentication_required" } }) },
      disputes: { list: vi.fn(async function* () { yield { status: "under_review" }; }) },
    };
    expect(await invoicePaymentContext(client as unknown as Stripe, "in_active", {})).toEqual({
      declineCode: null, failureCode: "authentication_required", paymentIntentStatus: "requires_action", disputeOpen: true,
      adviceCode: null, networkAdviceCode: null,
    });
  });
});
