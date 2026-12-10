import { recognizedDeclineCategory, type FailureCategory } from "./classify";

export type StripeDiagnosisKind =
  | "skip" | "hold" | "manual_review" | "authenticate"
  | "update_payment_method" | "wait_retry" | "payment_reminder";

export type StripeInvoiceDiagnosis = {
  kind: StripeDiagnosisKind;
  category: FailureCategory | "unknown";
  reason: string;
};

interface StripeDiagnosisInput {
  status: string;
  amountRemaining: number;
  disputeOpen?: boolean;
  promisedPaymentDate?: Date | null;
  stripePaymentContext?: Record<string, unknown> | null;
  legacyFailure?: { declineCode: string | null; failureCategory: string } | null;
  now?: Date;
}

function normalizedCode(value: unknown): string | null {
  return typeof value === "string" ? value.trim().toLowerCase() || null : null;
}

const AUTHENTICATION_CODES = new Set(["authentication_required", "invoice_payment_intent_requires_action", "payment_intent_action_required"]);
const KNOWN_ADVICE = new Set(["try_again_later", "do_not_try_again", "confirm_card_data"]);

export function diagnoseStripeInvoice(input: StripeDiagnosisInput): StripeInvoiceDiagnosis {
  const { stripePaymentContext: context, legacyFailure } = input;
  const now = input.now ?? new Date();
  if (input.status !== "open" || input.amountRemaining <= 0) {
    return { kind: "skip", category: "unknown", reason: "invoice_not_collectible" };
  }
  if (input.disputeOpen || context?.disputeState === "open") {
    return { kind: "hold", category: "unknown", reason: "dispute_open" };
  }
  if (input.promisedPaymentDate && input.promisedPaymentDate > now) {
    return { kind: "hold", category: "unknown", reason: "payment_promised" };
  }
  if (context?.paymentContextStatus === "permission_limited" || context?.disputeState === "unknown") {
    return { kind: "hold", category: "unknown", reason: "stripe_context_unavailable" };
  }

  const intentStatus = normalizedCode(context?.paymentIntentStatus);
  const decline = normalizedCode(context ? context.declineCode : legacyFailure?.declineCode);
  const error = normalizedCode(context?.failureCode);
  const advice = normalizedCode(context?.adviceCode);
  // Network codes are network-specific. Uninterpreted values cannot authorize a retry.
  if (normalizedCode(context?.networkAdviceCode) || (advice && !KNOWN_ADVICE.has(advice))) {
    return { kind: "manual_review", category: "unknown", reason: "issuer_advice_requires_review" };
  }
  if (intentStatus === "processing" || intentStatus === "requires_capture"
    || (intentStatus === "succeeded" && context?.collectionMethod !== "send_invoice")) {
    return { kind: "hold", category: "unknown", reason: "payment_state_requires_confirmation" };
  }
  if (advice !== "do_not_try_again" && (intentStatus === "requires_action"
    || context?.paymentActionRequired === true
    || (decline && AUTHENTICATION_CODES.has(decline))
    || (error && AUTHENTICATION_CODES.has(error)))) {
    return { kind: "authenticate", category: "hard", reason: "customer_authentication_required" };
  }

  const category = recognizedDeclineCategory(decline);
  if (category === "hard" || category === "expired" || advice === "do_not_try_again" || advice === "confirm_card_data") {
    return { kind: "update_payment_method", category: category === "expired" ? "expired" : "hard", reason: "payment_method_action_required" };
  }
  if (category === "soft") {
    const time = context?.nextPaymentAttempt;
    const attempts = context?.attemptCount;
    if (context && typeof time === "number" && time > now.getTime() / 1000
      && typeof attempts === "number" && attempts > 0
      && context.collectionMethod === "charge_automatically" && intentStatus === "requires_payment_method"
      && context.hasPaymentMethod === true && context.paymentMethodType === "card"
      && typeof context.paymentMethodCountry === "string" && context.paymentMethodCountry.toUpperCase() !== "IN") {
      return { kind: "wait_retry", category, reason: "stripe_retry_scheduled" };
    }
    return { kind: "manual_review", category, reason: "retry_not_confirmed" };
  }
  if (decline || error || context?.failureWithoutDetails || legacyFailure?.failureCategory === "unknown"
    || (!context && legacyFailure?.failureCategory !== "invoice_unpaid")) {
    return { kind: "manual_review", category: "unknown", reason: "failure_evidence_incomplete" };
  }
  if (context?.collectionMethod === "send_invoice" || legacyFailure?.failureCategory === "invoice_unpaid") {
    return { kind: "payment_reminder", category: "invoice_unpaid", reason: "invoice_balance_open" };
  }
  return { kind: "manual_review", category: "unknown", reason: "payment_method_unconfirmed" };
}
