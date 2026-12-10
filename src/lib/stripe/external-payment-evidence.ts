import type Stripe from "stripe";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { invoices, stripeConnections } from "@/db/schema";
import { connectionClient } from "./live";
import { stripeLivemodeMatches } from "./mode";
import { providerKindForConnection } from "./provider";
import { recoveryCredentialFingerprint } from "./recovery-links";

export interface StripeExternalPaymentCandidate {
  id: string;
  amount: number;
  currency: string;
  paidAt: Date;
  kind: "payment_record" | "payment_intent" | "charge" | "unknown";
}

type EvidenceResult =
  | { status: "available"; candidates: StripeExternalPaymentCandidate[]; credentialFingerprint: string; projectionVersion: number;
      invoiceSnapshot?: { status: string | null; amountPaid: number; amountRemaining: number } }
  | { status: "unavailable" | "not_found" };

export function toExternalPaymentCandidate(
  payment: Stripe.InvoicePayment,
  invoiceId: string,
  currency: string,
): StripeExternalPaymentCandidate | null {
  const linkedInvoice = typeof payment.invoice === "string" ? payment.invoice : payment.invoice?.id;
  const amount = payment.amount_paid;
  const paid = payment.status_transitions?.paid_at;
  if (linkedInvoice !== invoiceId || payment.currency !== currency || payment.status !== "paid"
    || !stripeLivemodeMatches(payment.livemode) || typeof amount !== "number" || !Number.isSafeInteger(amount)
    || amount <= 0 || typeof paid !== "number" || !Number.isSafeInteger(paid) || paid <= 0) return null;
  const type = payment.payment?.type;
  const record = payment.payment?.payment_record;
  let kind: StripeExternalPaymentCandidate["kind"] = "unknown";
  if (type === "payment_record" && record && typeof record !== "string"
    && stripeLivemodeMatches(record.livemode) && record.processor_details?.type === "custom"
    && record.amount_refunded?.currency === currency && record.amount_refunded.value === 0) {
    kind = "payment_record";
  } else if (type === "payment_intent") {
    kind = "payment_intent";
  } else if (type === "charge") {
    kind = "charge";
  }
  const paidAt = new Date(paid * 1000);
  return Number.isFinite(paidAt.getTime()) ? { id: payment.id, amount, currency, paidAt, kind } : null;
}

export async function readExternalStripeEvidence(
  orgId: string,
  invoiceId: string,
  selectedPaymentId?: string,
): Promise<EvidenceResult> {
  const [row] = await db.select({ invoice: invoices, connection: stripeConnections }).from(invoices)
    .innerJoin(stripeConnections, eq(invoices.connectionId, stripeConnections.id))
    .where(and(eq(invoices.id, invoiceId), eq(stripeConnections.orgId, orgId))).limit(1);
  if (!row) return { status: "not_found" };
  const { connection, invoice } = row;
  if (connection.status !== "active" || !connection.stripeAccountId || providerKindForConnection(connection) !== "live") {
    return { status: "unavailable" };
  }
  if (selectedPaymentId && !/^inpay_[a-zA-Z0-9]+$/.test(selectedPaymentId)) return { status: "not_found" };
  try {
    const { stripe, requestOptions } = connectionClient(connection);
    let invoiceSnapshot;
    let invoicePayments;
    if (selectedPaymentId) {
      const selected = await stripe.invoicePayments.retrieve(selectedPaymentId, { expand: ["payment.payment_record"] }, requestOptions);
      const remote = await stripe.invoices.retrieve(invoice.stripeInvoiceId, {}, requestOptions);
      if (remote.id !== invoice.stripeInvoiceId || remote.currency !== invoice.currency || !stripeLivemodeMatches(remote.livemode)) {
        return { status: "unavailable" };
      }
      invoicePayments = [selected];
      invoiceSnapshot = { status: remote.status, amountPaid: remote.amount_paid, amountRemaining: remote.amount_remaining };
    } else {
      invoicePayments = (await stripe.invoicePayments.list({
        invoice: invoice.stripeInvoiceId, status: "paid", limit: 100, expand: ["data.payment.payment_record"],
      }, requestOptions)).data;
    }
    return {
      status: "available",
      candidates: invoicePayments.flatMap((payment) => {
        if (selectedPaymentId && payment.id !== selectedPaymentId) return [];
        const candidate = toExternalPaymentCandidate(payment, invoice.stripeInvoiceId, invoice.currency);
        return candidate ? [candidate] : [];
      }),
      credentialFingerprint: recoveryCredentialFingerprint(connection),
      projectionVersion: invoice.stripeProjectionVersion,
      invoiceSnapshot,
    };
  } catch {
    return { status: "unavailable" };
  }
}
