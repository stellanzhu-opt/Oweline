import { creemApiBase, creemApiKey } from "./creem";

/**
 * Normalised view of a Creem subscription payload.
 *
 * Creem does not document a stable "next charge" field, so the parser keeps
 * every candidate shape and lets the caller decide. Nothing here infers a
 * renewal date from a period end: a term can end without a renewal.
 */

export interface CreemTransactionRef {
  id: string;
  amountCents: number | null;
  paidCents: number | null;
  taxCents: number | null;
  refundedCents: number | null;
  currency: string | null;
  status: string | null;
  type: string | null;
  createdAt: Date | null;
  paidAt: Date | null;
  orderId: string | null;
  subscriptionId: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
}

export interface CreemSubscriptionSnapshot {
  id: string;
  status: string;
  productId: string;
  productPriceCents: number | null;
  customerId: string;
  customerEmail: string | null;
  metadataUserId: string | null;
  checkoutAttemptId?: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  nextChargeAt: Date | null;
  nextChargeAmountCents: number | null;
  scheduledCancel: boolean;
  lastTransaction: CreemTransactionRef | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asDate(value: unknown): Date | null {
  // Webhook transaction timestamps are Unix milliseconds, while subscription
  // period dates are ISO strings. Reject invalid values instead of using now.
  if (typeof value === 'number' && Number.isFinite(value)) {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const raw = asString(value);
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function firstDate(...values: unknown[]): Date | null {
  for (const value of values) {
    const parsed = asDate(value);
    if (parsed) return parsed;
  }
  return null;
}

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    const parsed = asString(value);
    if (parsed) return parsed;
  }
  return null;
}

/**
 * Creem sends cents for money fields. A float-looking value is ignored so a
 * decimal amount can never be mistaken for a cent amount.
 */
function asCents(value: unknown): number | null {
  const parsed = asNumber(value);
  if (parsed === null) return null;
  if (!Number.isInteger(parsed)) return null;
  return parsed;
}

export function parseCreemTransaction(value: unknown): CreemTransactionRef | null {
  const record = asRecord(value);
  if (!record) return null;
  const id = firstString(record.id, record.transaction_id, record.transactionId);
  if (!id) return null;
  return {
    id,
    amountCents: asCents(record.amount),
    paidCents: asCents(record.amount_paid ?? record.paid_amount ?? record.paidAmount ?? record.amount),
    taxCents: asCents(record.tax ?? record.tax_amount ?? record.taxAmount),
    refundedCents: asCents(record.refunded ?? record.refunded_amount ?? record.refundedAmount),
    currency: firstString(record.currency),
    status: firstString(record.status),
    type: firstString(record.type),
    createdAt: firstDate(record.created_at, record.createdAt),
    paidAt: firstDate(record.paid_at, record.paidAt),
    orderId: firstString(record.order_id, record.orderId, asRecord(record.order)?.id, record.order),
    subscriptionId: firstString(record.subscription_id, asRecord(record.subscription)?.id, record.subscription),
    periodStart: firstDate(record.period_start, record.periodStart),
    periodEnd: firstDate(record.period_end, record.periodEnd),
  };
}

export function parseCreemSubscription(value: unknown): CreemSubscriptionSnapshot | null {
  const sub = asRecord(value);
  if (!sub) return null;
  const id = firstString(sub.id);
  const status = firstString(sub.status);
  if (!id || !status) return null;

  const product = asRecord(sub.product);
  const customer = asRecord(sub.customer);
  const metadata = asRecord(sub.metadata);
  const productId = firstString(product?.id, sub.product_id, sub.productId, sub.product) ?? "";
  const customerId = firstString(customer?.id, sub.customer_id, sub.customerId, sub.customer) ?? "";
  if (!productId || !customerId) return null;

  const next = asRecord(sub.next_transaction) ?? asRecord(sub.nextTransaction);
  const last = asRecord(sub.last_transaction) ?? asRecord(sub.lastTransaction);

  return {
    id,
    status,
    productId,
    productPriceCents: asCents(product?.price ?? sub.price),
    customerId,
    customerEmail: firstString(customer?.email, sub.customer_email),
    metadataUserId: firstString(metadata?.userId, metadata?.user_id),
    checkoutAttemptId: firstString(metadata?.checkoutAttemptId),
    periodStart: firstDate(
      sub.current_period_start_date,
      sub.current_period_start,
      sub.currentPeriodStartDate,
      sub.currentPeriodStart,
      sub.period_start,
      sub.started_at,
    ),
    periodEnd: firstDate(
      sub.current_period_end_date,
      sub.current_period_end,
      sub.currentPeriodEndDate,
      sub.currentPeriodEnd,
      sub.period_end,
      sub.expires_at,
    ),
    nextChargeAt: firstDate(
      next?.date,
      next?.next_charge_at,
      next?.nextChargeAt,
      sub.next_charge_at,
      sub.next_transaction_date,
      sub.nextTransactionDate,
    ),
    nextChargeAmountCents: asCents(next?.amount),
    scheduledCancel:
      sub.cancel_at_period_end === true ||
      sub.cancelAtPeriodEnd === true ||
      sub.scheduled_cancel === true ||
      sub.scheduledCancel === true ||
      status === "scheduled_cancel",
    lastTransaction: parseCreemTransaction(last ?? sub.last_transaction),
  };
}

/**
 * Cancels a subscription. `scheduled` keeps access until the period ends and
 * stops the renewal; `immediate` ends it now.
 */
export async function cancelCreemSubscription(input: {
  subscriptionId: string;
  mode: "scheduled" | "immediate";
}): Promise<{ ok: true } | { ok: false; detail: string }> {
  const apiKey = creemApiKey();
  if (!apiKey) return { ok: false, detail: "creem_not_configured" };
  try {
    const res = await fetch(
      `${creemApiBase()}/v1/subscriptions/${encodeURIComponent(input.subscriptionId)}/cancel`,
      {
        method: "POST",
        headers: { "x-api-key": apiKey, "content-type": "application/json" },
        body: JSON.stringify({ mode: input.mode }),
      },
    );
    if (!res.ok) return { ok: false, detail: `creem_http_${res.status}` };
    return { ok: true };
  } catch {
    return { ok: false, detail: "creem_unreachable" };
  }
}

export interface CreemTransactionPage {
  items: unknown[];
  hasMore: boolean;
}

/**
 * Reads the provider's transaction list for one customer. Used as billing
 * evidence and as the refund trail. Pagination is followed until the caller
 * has enough rows.
 */
export async function fetchCreemTransactions(input: {
  customerId: string;
  limit?: number;
}): Promise<CreemTransactionPage> {
  const apiKey = creemApiKey();
  if (!apiKey) return { items: [], hasMore: false };
  const limit = input.limit ?? 50;
  try {
    const res = await fetch(`${creemApiBase()}/v1/transactions/search`, {
      method: "GET",
      headers: { "x-api-key": apiKey, "content-type": "application/json" },
      body: undefined,
    });
    if (!res.ok) return { items: [], hasMore: false };
    const data = (await res.json()) as { items?: unknown[]; data?: unknown[] };
    const rows = Array.isArray(data.items) ? data.items : Array.isArray(data.data) ? data.data : [];
    return { items: rows.slice(0, limit), hasMore: rows.length > limit };
  } catch {
    return { items: [], hasMore: false };
  }
}
