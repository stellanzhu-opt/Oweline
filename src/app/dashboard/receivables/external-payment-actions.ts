"use server";

import { getReadyDb } from "@/db";
import { requireOrg } from "@/lib/org";
import { getOrgTier, isReadOnly } from "@/lib/plans/plan";
import { checkOrgAccess } from "@/lib/plans/entitlements";
import { mutateExternalPayment } from "@/lib/receivables/external-payments";
import { validId } from "@/lib/receivables/workbench";
import { requireLegalAcceptance } from "@/lib/security/authz";
import { externalPaymentEnabled } from "./external-payment-rollout";

export async function changeExternalPayment(data: FormData) {
  await getReadyDb();
  const actor = await requireLegalAcceptance();
  const { org } = await requireOrg();
  const { tier } = await getOrgTier(org.id);
  if (!externalPaymentEnabled(org.id) || isReadOnly(tier) || !(await checkOrgAccess(org.id, "approve")).allowed) return "not_found";
  const value = (name: string) => String(data.get(name) ?? "").trim();
  const type = value("change");
  const invoiceId = value("invoiceId");
  const requestKey = value("requestKey");
  if (!validId(invoiceId) || !validId(requestKey)) return "invalid";
  const scope = { orgId: org.id, invoiceId, actorId: actor.user.id, requestKey };
  if (type === "report") {
    const method = value("method");
    const amount = value("amount");
    const replacesId = value("replacesId") || undefined;
    if (!/^\d+$/.test(amount) || (replacesId && !validId(replacesId))
      || (method !== "bank_transfer" && method !== "check" && method !== "other")) return "invalid";
    return mutateExternalPayment({ ...scope, change: { type, amount: Number(amount), paidOn: value("paidOn"),
      method, reference: value("reference"), note: value("note"), replacesId } });
  }
  const id = value("caseId");
  const rawVersion = value("version");
  if (!validId(id) || !/^\d+$/.test(rawVersion)) return "invalid";
  const evidence = { id, version: Number(rawVersion), reason: value("reason") };
  if (type === "match") return mutateExternalPayment({ ...scope, change: { type, ...evidence, stripeInvoicePaymentId: value("stripeInvoicePaymentId") } });
  if (type !== "start_review" && type !== "verify" && type !== "reject" && type !== "revoke") return "invalid";
  return mutateExternalPayment({ ...scope, change: { type, ...evidence } });
}
