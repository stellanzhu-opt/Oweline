import type Stripe from "stripe";
import type { recordPaymentFacts } from "@/lib/receivables/payment-ledger";
import type { ConnectionClient } from "./live";
import { stripeLivemodeMatches } from "./mode";

type Fact = Parameters<typeof recordPaymentFacts>[2][number];
export type PaymentSnapshot = { facts: Fact[]; complete: boolean };

export function paymentLedgerWriteEnabled(): boolean {
  return process.env.PAYMENT_LEDGER_WRITE_ENABLED === "1";
}

function positive(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function epoch(value: number | null | undefined) {
  if (!positive(value)) return null;
  const date = new Date(value * 1000);
  return Number.isFinite(date.getTime()) ? date : null;
}

async function boundedPages<T extends { id: string }>(read: (cursor?: string) => Promise<{ data: T[]; has_more: boolean }>, deadline: number) {
  const rows: T[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 5 && Date.now() < deadline; page++) {
    const result = await read(cursor);
    rows.push(...result.data);
    if (!result.has_more) return { rows, complete: true };
    const next = result.data.at(-1)?.id;
    if (!next || next === cursor) break;
    cursor = next;
  }
  return { rows, complete: false };
}

export async function readPaymentLedgerSnapshot(client: ConnectionClient, invoice: Stripe.Invoice): Promise<PaymentSnapshot> {
  const { stripe, requestOptions } = client;
  const deadline = Date.now() + 7_500;
  const facts: Fact[] = [];
  try {
    const [payments, credits] = await Promise.all([
      boundedPages((starting_after) => stripe.invoicePayments.list({
        invoice: invoice.id, status: "paid", limit: 100, starting_after,
        expand: ["data.payment.payment_intent.latest_charge", "data.payment.charge", "data.payment.payment_record"],
      }, requestOptions), deadline),
      boundedPages((starting_after) => stripe.creditNotes.list({ invoice: invoice.id, limit: 100, starting_after }, requestOptions), deadline),
    ]);
    let complete = payments.complete && credits.complete;
    let applied = 0;
    const refunded = new Set<string>();
    for (const payment of payments.rows) {
      const invoiceId = typeof payment.invoice === "string" ? payment.invoice : payment.invoice?.id;
      const occurredAt = epoch(payment.status_transitions?.paid_at);
      if (invoiceId !== invoice.id || payment.currency !== invoice.currency || payment.status !== "paid"
        || !stripeLivemodeMatches(payment.livemode) || !occurredAt || !positive(payment.amount_paid)) {
        complete = false;
        continue;
      }
      applied += payment.amount_paid;
      const intent = payment.payment.payment_intent;
      const directCharge = payment.payment.charge;
      const record = payment.payment.payment_record;
      const charge = directCharge ?? (typeof intent === "object" ? intent?.latest_charge : null);
      const canonicalCharge = typeof charge === "object" && charge && stripeLivemodeMatches(charge.livemode) && charge.currency === invoice.currency ? charge : null;
      let kind: Fact["kind"] = "unknown_payment";
      let fundingId: string | undefined;
      let fundingAmount: number | undefined;
      if (canonicalCharge?.paid && (payment.payment.type === "payment_intent" || payment.payment.type === "charge")) {
        kind = "stripe_payment";
        fundingId = canonicalCharge.id;
        fundingAmount = canonicalCharge.amount_captured;
      } else if (payment.payment.type === "payment_record" && typeof record === "object" && record
        && stripeLivemodeMatches(record.livemode) && record.processor_details?.type === "custom"
        && record.amount_requested.currency === invoice.currency) {
        kind = "stripe_external";
        fundingId = record.id;
        fundingAmount = record.amount_requested.value;
        // Aggregate refunded amounts on PaymentRecord do not identify refund time.
        if (record.amount_refunded.value !== 0) complete = false;
      }
      facts.push({ sourceId: payment.id, kind, amount: payment.amount_paid, occurredAt, fundingId, fundingAmount });
      if (kind === "unknown_payment" || !positive(fundingAmount)) complete = false;
      if (canonicalCharge && canonicalCharge.amount_refunded > 0 && !refunded.has(canonicalCharge.id)) {
        refunded.add(canonicalCharge.id);
        if (canonicalCharge.amount_captured !== payment.amount_paid) { complete = false; continue; }
        const refunds = await boundedPages((starting_after) => stripe.refunds.list({
          charge: canonicalCharge.id, limit: 100, starting_after,
        }, requestOptions), deadline);
        let refundTotal = 0;
        for (const refund of refunds.rows) {
          if (refund.status !== "succeeded") continue;
          const refundedAt = epoch(refund.created);
          if (!refundedAt || refund.currency !== invoice.currency || !positive(refund.amount)
            || (typeof refund.charge === "string" ? refund.charge : refund.charge?.id) !== canonicalCharge.id) {
            complete = false;
            continue;
          }
          refundTotal += refund.amount;
          facts.push({ sourceId: refund.id, kind: "refund", amount: refund.amount, occurredAt: refundedAt });
        }
        if (!refunds.complete || refundTotal !== canonicalCharge.amount_refunded) complete = false;
      }
    }
    let preCredits = 0;
    let postCredits = 0;
    for (const credit of credits.rows) {
      if (credit.status === "void") continue;
      const creditedAt = epoch(credit.created);
      if ((typeof credit.invoice === "string" ? credit.invoice : credit.invoice.id) !== invoice.id
        || !stripeLivemodeMatches(credit.livemode) || credit.currency !== invoice.currency
        || !creditedAt || !positive(credit.amount)) { complete = false; continue; }
      preCredits += credit.pre_payment_amount;
      postCredits += credit.post_payment_amount;
      facts.push({ sourceId: credit.id, kind: "credit_note", amount: credit.amount, occurredAt: creditedAt });
    }
    if (positive(invoice.amount_overpaid)) {
      const last = facts.filter(({ kind }) => kind === "stripe_payment" || kind === "stripe_external")
        .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())[0]?.occurredAt;
      if (last) facts.push({ sourceId: invoice.id, kind: "overpayment", amount: invoice.amount_overpaid, occurredAt: last });
      else complete = false;
    }
    return { facts, complete: complete && applied === invoice.amount_paid
      && preCredits === invoice.pre_payment_credit_notes_amount && postCredits === invoice.post_payment_credit_notes_amount };
  } catch {
    return { facts, complete: false };
  }
}
