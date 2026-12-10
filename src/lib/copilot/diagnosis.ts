import { z } from "zod";
import { diagnoseStripeInvoice } from "@/lib/stripe/diagnosis";
import type { CaseRow } from "@/lib/receivables/workbench";

const diagnosisSchema = z.object({
  failureCategory: z.enum(["expired", "soft", "hard", "action_required", "invoice_unpaid", "unknown"]),
  recommendedAction: z.enum(["reconcile_external_payment", "resolve_paid", "close_case", "historical",
    "hold_dispute", "hold_customer_dispute", "hold_sending", "verify_promise", "wait_promise", "broken_promise",
    "review_promise", "manual_review", "authenticate", "update_payment_method", "request_payment_method",
    "wait_retry", "wait_due", "review_reminder"]),
  urgency: z.enum(["low", "normal", "high"]),
  customerActionRequired: z.boolean(),
  confidence: z.enum(["high", "medium", "low"]),
  explanation: z.string(),
  evidence: z.array(z.object({ field: z.string(), value: z.union([z.string(), z.number()]) })),
});

export type CopilotDiagnosisFacts = Pick<CaseRow, "status" | "amount_remaining" | "currency" | "age" | "dispute_open"
  | "promised_date" | "action" | "decline_code" | "failure_category" | "attempts" | "sync_status" | "next_attempt">
  & { context?: unknown };

export function copilotDiagnosis(row: CopilotDiagnosisFacts, now: Date, followup: { label: string; at: Date | string } | undefined) {
  const context = row.context && typeof row.context === "object"
    ? row.context as Record<string, unknown> : null;
  const diagnosis = diagnoseStripeInvoice({
    status: row.status, amountRemaining: row.amount_remaining, disputeOpen: row.dispute_open,
    promisedPaymentDate: row.promised_date ? new Date(row.promised_date) : null,
    stripePaymentContext: context, now,
    legacyFailure: row.failure_category ? { declineCode: row.decline_code, failureCategory: row.failure_category } : null,
  });
  const customerActionRequired = ["authenticate", "update_payment_method", "request_payment_method"].includes(row.action);
  const statusKnown = context?.paymentContextStatus === "complete" && context.disputeState !== "unknown";
  const evidence = [
    { field: "invoice_status", value: row.status },
    { field: "balance_minor_units", value: row.amount_remaining },
    { field: "currency", value: row.currency },
    ...Object.entries({
      decline_code: context?.declineCode ?? row.decline_code, payment_error: context?.failureCode,
      advice_code: context?.adviceCode, network_advice: context?.networkAdviceCode,
      collection_method: context?.collectionMethod, payment_method: context?.paymentMethodType,
      attempts: row.attempts == null ? null : Number(row.attempts), sync_status: row.sync_status,
    }).flatMap(([field, value]) => typeof value === "string" || typeof value === "number" ? [{ field, value }] : []),
    ...(row.action === "wait_retry" && row.next_attempt != null
      ? [{ field: "scheduled_retry", value: new Date(Number(row.next_attempt) * 1000).toISOString() }] : []),
    ...(followup ? [{ field: "latest_followup", value: followup.label },
      { field: "followup_time", value: new Date(followup.at).toISOString() }] : []),
  ];
  return diagnosisSchema.parse({
    failureCategory: diagnosis.kind === "authenticate" ? "action_required" : diagnosis.category,
    recommendedAction: row.action,
    urgency: customerActionRequired || row.age >= 31 ? "high" : row.action === "wait_retry" ? "low" : "normal",
    customerActionRequired,
    confidence: row.action === "manual_review" ? "low" : statusKnown ? "high" : "medium",
    explanation: diagnosis.reason,
    evidence,
  });
}
