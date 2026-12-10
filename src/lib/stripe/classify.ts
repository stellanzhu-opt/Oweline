export type FailureCategory = "soft" | "expired" | "hard" | "invoice_unpaid";

const SOFT = new Set([
  "generic_decline", "insufficient_funds", "try_again_later", "processing_error",
  "do_not_honor", "reenter_transaction", "temporary_decline",
  // ACH debits: temp conditions — a polite retry usually lands
  "not_authorized", "retry_debit_bank_account", "bank_account_restricted",
]);
const EXPIRED = new Set(["expired_card", "bank_account_verification_failed"]);
const HARD = new Set([
  "lost_card", "card_lost", "stolen_card", "fraudulent", "do_not_try_again",
  "highest_risk_level", "incorrect_number", "revocation_of_authorization",
  "revocation_of_all_authorizations", "pickup_card", "transaction_not_allowed",
  // ACH debits: the bank account itself is gone — only a new payment method helps
  "account_closed", "account_frozen", "no_account", "invalid_account_number", "debit_not_authorized",
]);

export function recognizedDeclineCategory(code: string | null): FailureCategory | "unknown" {
  if (!code) return "unknown";
  if (EXPIRED.has(code)) return "expired";
  if (HARD.has(code)) return "hard";
  if (SOFT.has(code)) return "soft";
  return "unknown";
}

/**
 * Map a Stripe decline code to a dunning category.
 * Empty values denote ordinary unpaid invoices when the caller has no failure.
 * Verified failures with missing reason are stored as unknown by their caller.
 */
export function classifyDecline(code: string | null | undefined): FailureCategory | "unknown" {
  const c = (code ?? "").toLowerCase().trim();
  if (!c) return "invoice_unpaid";
  return recognizedDeclineCategory(c);
}

export const stripeDeclineCodes = { soft: [...SOFT], expired: [...EXPIRED], hard: [...HARD] } as const;
