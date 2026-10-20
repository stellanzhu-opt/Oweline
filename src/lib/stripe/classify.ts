export type FailureCategory = "soft" | "expired" | "hard" | "invoice_unpaid";

const SOFT = new Set([
  "generic_decline", "insufficient_funds", "try_again_later", "processing_error",
  "do_not_honor", "reenter_transaction", "temporary_decline",
  // ACH debits: temp conditions — a polite retry usually lands
  "not_authorized", "retry_debit_bank_account", "bank_account_restricted",
]);
const EXPIRED = new Set(["expired_card", "bank_account_verification_failed"]);
const HARD = new Set([
  "card_lost", "stolen_card", "fraudulent", "do_not_try_again",
  // ACH debits: the bank account itself is gone — only a new payment method helps
  "account_closed", "account_frozen", "no_account", "invalid_account_number", "debit_not_authorized",
]);

/**
 * Map a Stripe decline code to a dunning category.
 * Unknown / missing codes fall back to "soft" when a card was involved
 * (callers pass null for non-card invoice non-payment → invoice_unpaid).
 */
export function classifyDecline(code: string | null | undefined): FailureCategory {
  const c = (code ?? "").toLowerCase().trim();
  if (!c) return "invoice_unpaid";
  if (EXPIRED.has(c)) return "expired";
  if (HARD.has(c)) return "hard";
  if (SOFT.has(c)) return "soft";
  return "soft";
}

