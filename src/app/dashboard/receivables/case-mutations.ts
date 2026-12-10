"use server";

import { getReadyDb } from "@/db";
import { requireOrg } from "@/lib/org";
import { getOrgTier, isReadOnly } from "@/lib/plans/plan";
import { mutateCase } from "@/lib/receivables/cases";
import { caseWorkflowEnabled } from "@/lib/receivables/case-rollout";
import { checkOrgAccess } from "@/lib/plans/entitlements";
import { validId } from "@/lib/receivables/workbench";
import { requireLegalAcceptance } from "@/lib/security/authz";

export async function changeReceivableCase(data: FormData) {
  await getReadyDb();
  const actor = await requireLegalAcceptance();
  const { org } = await requireOrg();
  const { tier } = await getOrgTier(org.id);
  if (!caseWorkflowEnabled(org.id) || isReadOnly(tier) || !(await checkOrgAccess(org.id, "approve")).allowed) return "not_found";
  const value = (name: string) => String(data.get(name) ?? "").trim();
  const type = value("change");
  if (type !== "create_promise" && type !== "update_promise" && type !== "cancel_promise"
    && type !== "open_dispute" && type !== "update_dispute" && type !== "resolve_dispute") return "invalid";
  const invoiceId = value("invoiceId");
  const caseId = value("caseId") || undefined;
  const requestKey = value("requestKey");
  const rawVersion = value("version");
  const rawAmount = value("amount");
  if (!validId(invoiceId) || !validId(requestKey) || (caseId && !validId(caseId))
    || (rawVersion && !/^\d+$/.test(rawVersion)) || (rawAmount && !/^\d+$/.test(rawAmount))) return "invalid";
  return mutateCase({
    orgId: org.id, invoiceId, actorId: actor.user.id, requestKey,
    version: rawVersion ? Number(rawVersion) : undefined,
    change: {
      type, caseId, amount: rawAmount ? Number(rawAmount) : undefined,
      dueDate: value("dueDate") || undefined, followupDate: value("followupDate") || undefined,
      source: value("source") || undefined, note: value("note") || undefined, reason: value("reason") || undefined,
    },
  });
}
