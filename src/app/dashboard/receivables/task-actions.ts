"use server";

import { sql } from "drizzle-orm";
import { db, getReadyDb } from "@/db";
import { requireOrg } from "@/lib/org";
import { checkOrgAccess } from "@/lib/plans/entitlements";
import { getOrgTier, isReadOnly } from "@/lib/plans/plan";
import { mutateReceivableTask, taskOperations, taskWorkflowEnabled } from "@/lib/receivables/tasks";
import { validId } from "@/lib/receivables/workbench";
import { requireLegalAcceptance } from "@/lib/security/authz";

export async function changeReceivableTask(data: FormData) {
  await getReadyDb();
  const actor = await requireLegalAcceptance();
  const { org } = await requireOrg();
  const { tier } = await getOrgTier(org.id);
  if (!taskWorkflowEnabled(org.id) || isReadOnly(tier) || !(await checkOrgAccess(org.id, "approve")).allowed) return "not_found";
  const value = (name: string) => String(data.get(name) ?? "").trim();
  const operation = taskOperations.find((candidate) => candidate === value("change"));
  const invoiceId = value("invoiceId"), key = value("requestKey"), id = value("caseId") || undefined,
    version = value("version") ? Number(value("version")) : undefined;
  if (!operation || !validId(invoiceId) || !validId(key) || (id && !validId(id))
    || (version !== undefined && (!Number.isSafeInteger(version) || version < 0))) return "invalid";
  const raw = value("date");
  let date: Date | undefined;
  if (raw) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) return "invalid";
    const check = new Date(`${raw}Z`);
    if (!Number.isFinite(check.getTime()) || check.toISOString().slice(0, 16) !== raw) return "invalid";
    let zone = org.timezone;
    try { new Intl.DateTimeFormat("en", { timeZone: zone }); } catch { zone = "UTC"; }
    const utc = sql`cast(${raw} as timestamp) at time zone cast(${zone} as text)`;
    const result = await db.execute<{ utc: string; local: string }>(sql`
      select to_char(${utc} at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') as utc,
        to_char(${utc} at time zone cast(${zone} as text), 'YYYY-MM-DD"T"HH24:MI') as local`);
    const parsed = (Array.isArray(result) ? result : result.rows)[0];
    if (parsed.local !== raw) return "invalid";
    date = new Date(parsed.utc);
  }
  return mutateReceivableTask({ orgId: org.id, actorId: actor.user.id, invoiceId, key, operation, id, version, date,
    title: value("title"), description: value("description"), priority: Number(value("priority")) });
}
