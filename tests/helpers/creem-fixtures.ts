import { CREEM_PRODUCTS, TEST_USER_ID } from './billing-db';

/** Field shapes from https://docs.creem.io/code/webhooks (paid/refund/dispute). */
export function officialPaidSubscription(input: {
  transactionId?: string; subscriptionId?: string; customerId?: string;
  productId?: string; price?: number; paid?: number; refunded?: number;
  start?: Date; end?: Date; status?: string;
} = {}): Record<string, unknown> {
  const start = input.start ?? new Date(Date.now() - 86_400_000);
  const end = input.end ?? new Date(Date.now() + 29 * 86_400_000);
  const id = input.subscriptionId ?? 'sub_official';
  const price = input.price ?? 4900;
  return {
    id, status: input.status ?? 'active',
    product: { id: input.productId ?? CREEM_PRODUCTS['starter:month'], price, currency: 'USD' },
    customer: { id: input.customerId ?? 'cust_official', email: 'owner@example.com' },
    metadata: { userId: TEST_USER_ID },
    current_period_start_date: start.toISOString(), current_period_end_date: end.toISOString(),
    last_transaction: { id: input.transactionId ?? 'tran_official', object: 'transaction',
      amount: price, amount_paid: input.paid ?? price, tax_amount: 0, currency: 'USD',
      type: 'invoice', status: input.refunded ? 'refunded' : 'paid',
      refunded_amount: input.refunded ?? null, order: 'ord_official', subscription: id,
      period_start: start.getTime(), period_end: end.getTime(), created_at: start.getTime() },
  };
}

export function officialRefund(subscription = officialPaidSubscription(), amount = 4900, refundId = 'ref_official') {
  const transaction = subscription.last_transaction as Record<string, unknown>;
  return { id: refundId, status: 'succeeded', refund_amount: amount, refund_currency: 'USD',
    transaction: { ...transaction, status: 'refunded', refunded_amount: amount },
    subscription: { ...subscription, product: (subscription.product as Record<string, unknown>).id,
      customer: (subscription.customer as Record<string, unknown>).id },
    customer: subscription.customer, created_at: Date.now() };
}

export function officialDispute(subscription = officialPaidSubscription()) {
  return { id: 'disp_official', amount: 4900, currency: 'USD',
    transaction: { ...(subscription.last_transaction as object), status: 'chargeback' },
    subscription: { ...subscription, product: (subscription.product as Record<string, unknown>).id,
      customer: (subscription.customer as Record<string, unknown>).id },
    customer: subscription.customer, created_at: Date.now() };
}
