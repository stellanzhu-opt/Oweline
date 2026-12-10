import type Stripe from "stripe";

function objectId(value: unknown): string | null {
  if (typeof value === "string") return value;
  return value && typeof value === "object" && "id" in value && typeof value.id === "string" ? value.id : null;
}

const CLOSED_DISPUTES = new Set(["won", "lost", "warning_closed", "prevented"]);

async function hasOpenDispute(stripe: Stripe, charge: Stripe.Charge, options: Stripe.RequestOptions): Promise<boolean> {
  if (!charge.disputed) return false;
  let found = false;
  for await (const dispute of stripe.disputes.list({ charge: charge.id, limit: 100 }, options)) {
    found = true;
    if (!CLOSED_DISPUTES.has(dispute.status)) return true;
  }
  // A disputed charge without a visible dispute record is still unsafe to chase.
  return !found;
}

export interface InvoicePaymentContext {
  declineCode: string | null;
  failureCode: string | null;
  adviceCode?: string | null;
  networkAdviceCode?: string | null;
  hasPaymentMethod?: boolean;
  paymentMethodType?: string | null;
  paymentMethodCountry?: string | null;
  paymentIntentStatus: string | null;
  disputeOpen: boolean;
}

export function stripePaymentFacts(invoice: Stripe.Invoice, context: InvoicePaymentContext | null) {
  return {
    declineCode: context?.declineCode ?? null,
    failureCode: context?.failureCode ?? null,
    adviceCode: context?.adviceCode ?? null,
    networkAdviceCode: context?.networkAdviceCode ?? null,
    hasPaymentMethod: context?.hasPaymentMethod ?? false,
    paymentMethodType: context?.paymentMethodType ?? null,
    paymentMethodCountry: context?.paymentMethodCountry ?? null,
    collectionMethod: invoice.collection_method ?? null,
    paymentIntentStatus: context?.paymentIntentStatus ?? null,
    attemptCount: invoice.attempt_count,
    nextPaymentAttempt: invoice.next_payment_attempt ?? null,
    paymentActionRequired: context?.paymentIntentStatus === "requires_action",
    disputeState: context === null ? "unknown" : context.disputeOpen ? "open" : "closed",
    paymentContextStatus: context === null ? "permission_limited" : "complete",
  };
}

/** Invoice finalization errors are not card declines. Read the actual payment. */
export async function invoicePaymentContext(stripe: Stripe, invoiceId: string, options: Stripe.RequestOptions): Promise<InvoicePaymentContext> {
  let declineCode: string | null = null;
  let failureCode: string | null = null;
  let paymentIntentStatus: string | null = null;
  let disputeOpen = false;
  let selectedRank = -1;
  let selectedCreated = -1;
  let adviceCode: string | null = null;
  let networkAdviceCode: string | null = null;
  let methodFacts: Pick<InvoicePaymentContext, "hasPaymentMethod" | "paymentMethodType" | "paymentMethodCountry"> = {};
  for await (const item of stripe.invoicePayments.list({
    invoice: invoiceId, limit: 100, expand: ["data.payment.payment_intent.latest_charge", "data.payment.charge"],
  }, options)) {
    let charge: Stripe.Charge | null = null;
    let decline: string | null = null;
    let failure: string | null = null;
    let intentStatus: string | null = null;
    let paymentMethod: Stripe.PaymentIntent["payment_method"] = null;
    let advice: string | null = null;
    let networkAdvice: string | null = null;
    const reference = item.payment.payment_intent;
    if (reference) {
      const intent = typeof reference === "string"
        ? await stripe.paymentIntents.retrieve(reference, { expand: ["latest_charge"] }, options)
        : reference;
      decline = intent.last_payment_error?.decline_code ?? null;
      failure = intent.last_payment_error?.code ?? null;
      advice = intent.last_payment_error?.advice_code ?? null;
      networkAdvice = intent.last_payment_error?.network_advice_code ?? null;
      paymentMethod = intent.payment_method ?? null;
      intentStatus = intent.status ?? null;
      charge = typeof intent.latest_charge === "string" ? await stripe.charges.retrieve(intent.latest_charge, {}, options) : intent.latest_charge;
    } else if (item.payment.charge) {
      charge = typeof item.payment.charge === "string" ? await stripe.charges.retrieve(item.payment.charge, {}, options) : item.payment.charge;
      failure = charge.failure_code;
    }
    if (reference || charge) {
      const rank = (item.status === "open" ? 2 : 0) + (item.is_default ? 1 : 0);
      const created = item.created ?? 0;
      if (rank > selectedRank || (rank === selectedRank && created > selectedCreated)) {
        selectedRank = rank;
        selectedCreated = created;
        declineCode = decline;
        failureCode = failure;
        paymentIntentStatus = intentStatus;
        adviceCode = advice ?? charge?.outcome?.advice_code ?? null;
        networkAdviceCode = networkAdvice ?? charge?.outcome?.network_advice_code ?? null;
        if (paymentMethod) {
          const details = charge?.payment_method_details;
          methodFacts = {
            hasPaymentMethod: true,
            paymentMethodType: typeof paymentMethod === "object" ? paymentMethod.type : details?.type ?? null,
            paymentMethodCountry: typeof paymentMethod === "object" ? paymentMethod.card?.country ?? null : details?.card?.country ?? null,
          };
        } else {
          methodFacts = {};
        }
      }
    }
    if (charge && !disputeOpen) disputeOpen = await hasOpenDispute(stripe, charge, options);
  }
  return { declineCode, failureCode, paymentIntentStatus, disputeOpen, adviceCode, networkAdviceCode, ...methodFacts };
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
