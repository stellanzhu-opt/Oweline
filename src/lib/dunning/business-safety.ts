/** Stable accounting anchor; reconciliation must not make old invoices younger. */
export function invoiceDueDate(invoice: { created: number; due_date?: number | null; status_transitions?: { finalized_at?: number | null } | null }): Date {
  return new Date((invoice.due_date ?? invoice.status_transitions?.finalized_at ?? invoice.created) * 1000);
}

export function selectedApprovalIds(values: unknown[]): string[] {
  return [...new Set(values.filter((value): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)))].slice(0, 50);
}

export function aggregateDeliveryStatus(statuses: string[]): "sent" | "partially_sent" | "failed" {
  if (statuses.length > 0 && statuses.every((status) => status === "sent")) return "sent";
  return statuses.some((status) => status === "sent") ? "partially_sent" : "failed";
}

export function stripeCollectionHold(email: string, context: Record<string, unknown> | null) {
  const recipient = email.trim();
  if (context?.recipientMissing === true || recipient.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(recipient)) {
    return "customer_email_missing";
  }
  if (context?.paymentContextStatus === "permission_limited" || context?.disputeState === "unknown") {
    return "stripe_context_unavailable";
  }
  return null;
}
