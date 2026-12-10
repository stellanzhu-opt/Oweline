import { createHash } from "node:crypto";
import { getAppUrl } from "@/lib/app-url";
import { signToken } from "@/lib/crypto";
import { buildDunningEmail, DUNNING_INSTRUCTIONS, type DunningEmailInput, type DunningAction, type DunningInstruction, type Tone } from "@/lib/email/templates";
import type { StripeDiagnosisKind } from "@/lib/stripe/diagnosis";
import type { customers, dunningEvents, dunningRules, invoices, orgs } from "@/db/schema";

export function actionForDiagnosis(kind: StripeDiagnosisKind): DunningAction {
  if (kind === "payment_reminder") return "pay_invoice";
  if (kind === "authenticate" || kind === "update_payment_method" || kind === "wait_retry") return kind;
  return "manual_review";
}

export function renderReminderForRecipient(input: {
  event: typeof dunningEvents.$inferSelect;
  invoice: typeof invoices.$inferSelect;
  rule: typeof dunningRules.$inferSelect;
  customer: typeof customers.$inferSelect;
  org: typeof orgs.$inferSelect;
}, action: DunningAction, recipient: string, hostedUrl = input.invoice.hostedUrl, manual = false, verifiedRecoveryLink?: DunningEmailInput["verifiedRecoveryLink"],
  copy?: Pick<DunningEmailInput, "locale" | "tone" | "closingNote">) {
  const { event, invoice, rule, customer, org } = input;
  return buildDunningEmail({
    brandName: org.brandName, customerName: customer.name,
    invoiceRef: invoice.stripeInvoiceId.replace("in_demo_", "#").slice(-8),
    amountDueCents: invoice.amountRemaining, currency: invoice.currency,
    dueDate: invoice.dueDate, hostedUrl, verifiedRecoveryLink, tone: rule.tone as Tone, category: rule.category, action, manual,
    instruction: org.dunningInstruction && Object.hasOwn(DUNNING_INSTRUCTIONS, org.dunningInstruction)
      ? org.dunningInstruction as DunningInstruction : null,
    unsubscribeUrl: getAppUrl() + "/api/unsubscribe/" + signToken({
      email: recipient, orgId: org.id, type: "unsubscribe", exp: event.createdAt.getTime() + 180 * 86_400_000,
    }),
    ...copy,
  });
}

export function reminderApprovalHash(facts: object): string {
  return createHash("sha256").update(JSON.stringify(facts)).digest("hex");
}

export function recipientCandidates(primary: string, contacts: string[], configured: string[]): string[] {
  const includeContacts = configured.length === 0 || configured.includes("billing");
  return [...new Set([
    primary,
    ...(includeContacts ? contacts : []),
    ...configured.filter((value) => value.includes("@")),
  ].map((email) => email.trim().toLowerCase()))]
    .filter((email) => email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email));
}
