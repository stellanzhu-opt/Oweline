import type Stripe from "stripe";
import { afterEach, expect, it, vi } from "vitest";
import { readPaymentLedgerSnapshot } from "@/lib/stripe/payment-ledger-snapshot";

afterEach(() => vi.unstubAllEnvs());

function fixture() {
  vi.stubEnv("STRIPE_EXPECT_LIVEMODE", "false");
  const invoice = { id: "in_ledger", livemode: false, currency: "usd", amount_paid: 600, amount_overpaid: 0,
    pre_payment_credit_notes_amount: 100, post_payment_credit_notes_amount: 0 } as Stripe.Invoice;
  const payment = (id: string, amount: number, chargeId: string) => ({
    id, invoice: invoice.id, currency: "usd", status: "paid", livemode: false, amount_paid: amount,
    status_transitions: { paid_at: 1_800_000_000 },
    payment: { type: "charge", charge: { id: chargeId, paid: true, livemode: false, currency: "usd",
      amount_captured: amount, amount_refunded: id === "inpay_first" ? 25 : 0 } },
  });
  const list = vi.fn()
    .mockResolvedValueOnce({ data: [payment("inpay_first", 200, "ch_first")], has_more: true })
    .mockResolvedValueOnce({ data: [payment("inpay_second", 400, "ch_second")], has_more: false });
  const credit = { id: "cn_first", invoice: invoice.id, amount: 100, pre_payment_amount: 100, post_payment_amount: 0,
    livemode: false, currency: "usd", created: 1_800_000_001, status: "issued" };
  const stripe = {
    invoicePayments: { list },
    creditNotes: { list: vi.fn().mockResolvedValue({ data: [credit], has_more: false }) },
    refunds: { list: vi.fn().mockResolvedValue({ data: [{ id: "re_first", charge: "ch_first", status: "succeeded",
      currency: "usd", amount: 25, created: 1_800_000_002 }], has_more: false }) },
  } as unknown as Stripe;
  return { stripe, invoice, list };
}

it("collects all allocations and separates refunds and credits", async () => {
  const { stripe, invoice, list } = fixture();
  const result = await readPaymentLedgerSnapshot({ stripe, requestOptions: {} }, invoice);
  expect(list).toHaveBeenNthCalledWith(2, expect.objectContaining({ starting_after: "inpay_first" }), {});
  expect(result).toMatchObject({ complete: true, facts: [
    { sourceId: "inpay_first", kind: "stripe_payment", amount: 200 },
    { sourceId: "re_first", kind: "refund", amount: 25 },
    { sourceId: "inpay_second", kind: "stripe_payment", amount: 400 },
    { sourceId: "cn_first", kind: "credit_note", amount: 100 },
  ] });
});

it("keeps observed facts but rejects incomplete or out-of-band amounts with no allocation", async () => {
  const { stripe, invoice, list } = fixture();
  list.mockReset().mockResolvedValue({ data: [], has_more: true });
  const result = await readPaymentLedgerSnapshot({ stripe, requestOptions: {} }, invoice);
  expect(result).toMatchObject({ complete: false, facts: [{ kind: "credit_note" }] });
});
