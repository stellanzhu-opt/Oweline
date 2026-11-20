import type Stripe from "stripe";

function objectId(value: unknown): string | null {
  if (typeof value === "string") return value;
  return value && typeof value === "object" && "id" in value && typeof value.id === "string" ? value.id : null;
}

/** Invoice finalization errors are not card declines. Read the actual payment. */
export async function invoicePaymentContext(stripe: Stripe, invoiceId: string, options: Stripe.RequestOptions): Promise<{ declineCode: string | null; disputeOpen: boolean }> {
  let declineCode: string | null = null;
  let disputeOpen = false;
  for await (const item of stripe.invoicePayments.list({ invoice: invoiceId, limit: 100 }, options)) {
    let charge: Stripe.Charge | null = null;
    const reference = item.payment.payment_intent;
    if (reference) {
      const intent = typeof reference === "string"
        ? await stripe.paymentIntents.retrieve(reference, { expand: ["latest_charge"] }, options)
        : reference;
      declineCode ??= intent.last_payment_error?.decline_code ?? intent.last_payment_error?.code ?? null;
      charge = typeof intent.latest_charge === "string" ? await stripe.charges.retrieve(intent.latest_charge, {}, options) : intent.latest_charge;
    } else if (item.payment.charge) {
      charge = typeof item.payment.charge === "string" ? await stripe.charges.retrieve(item.payment.charge, {}, options) : item.payment.charge;
      declineCode ??= charge.failure_code;
    }
    disputeOpen ||= Boolean(charge?.disputed);
  }
  return { declineCode, disputeOpen };
}

/** Dispute webhooks contain charge/payment_intent, not an invoice field. */
export async function disputeInvoiceId(stripe: Stripe, dispute: Record<string, unknown>, options: Stripe.RequestOptions): Promise<string | null> {
  const direct = objectId(dispute.invoice);
  if (direct) return direct;
  let intentId = objectId(dispute.payment_intent);
  if (!intentId && objectId(dispute.charge)) {
    const charge = await stripe.charges.retrieve(objectId(dispute.charge)!, {}, options);
    const legacyInvoice = objectId((charge as unknown as Record<string, unknown>).invoice);
    if (legacyInvoice) return legacyInvoice;
    intentId = objectId(charge.payment_intent);
  }
  if (!intentId) return null;
  for await (const payment of stripe.invoicePayments.list({ payment: { type: "payment_intent", payment_intent: intentId }, limit: 100 }, options)) {
    return objectId(payment.invoice);
  }
  return null;
}
