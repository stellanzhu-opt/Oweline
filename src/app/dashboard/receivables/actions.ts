"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { db, getReadyDb } from "@/db";
import { invoices, receivableReviews, stripeConnections } from "@/db/schema";
import { isInvoiceOwnedByOrg, requireOrg } from "@/lib/org";
import { getOrgTier, isReadOnly } from "@/lib/plans/plan";
import { recordReceivablesEvent } from "@/lib/receivables-telemetry";
import { validId } from "@/lib/receivables/workbench";

export async function markReviewed(data: FormData) {
  await getReadyDb();
  const { org } = await requireOrg();
  const rawId = data.get("invoiceId");
  const rawVersion = data.get("version");
  const id = typeof rawId === "string" ? rawId : undefined;
  const version = typeof rawVersion === "string" && /^\d+$/.test(rawVersion) ? Number(rawVersion) : NaN;
  if (!validId(id) || !Number.isSafeInteger(version) || version < 0) notFound();
  const { tier } = await getOrgTier(org.id);
  if (isReadOnly(tier) || !tier.features.dashboards) notFound();
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ version: invoices.stripeProjectionVersion, status: invoices.status, active: stripeConnections.status })
      .from(invoices)
      .innerJoin(stripeConnections, eq(stripeConnections.id, invoices.connectionId))
      .where(and(eq(invoices.id, id), eq(stripeConnections.orgId, org.id)))
      .for("update");
    if (!row) notFound();
    if (row.version !== version || row.active !== "active" || row.status !== "open") return;
    await tx.insert(receivableReviews).values({
      orgId: org.id, invoiceId: id, reviewedBy: org.ownerUserId, projectionVersion: row.version,
    }).onConflictDoNothing();
  });
  revalidatePath("/dashboard/receivables");
}


export async function trackCaseVisit(id?: string) {
  await getReadyDb();
  const { org } = await requireOrg();
  if (id === undefined) {
    await recordReceivablesEvent({ event: "action_queue_opened", orgId: org.id });
  } else if (validId(id) && await isInvoiceOwnedByOrg(id, org.id)) {
    await Promise.all([
      recordReceivablesEvent({ event: "case_viewed", orgId: org.id }),
      recordReceivablesEvent({ event: "recommendation_viewed", orgId: org.id }),
    ]);
  }
}
