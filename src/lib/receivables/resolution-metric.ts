import type { DbExecutor } from "@/db/executor";
import { receivablesProductEvents } from "@/db/schema";

/** Called in the invoice projection transaction after a confirmed terminal transition. */
export async function recordReceivableResolution(tx: DbExecutor, orgId: string, invoiceId: string) {
  await tx.insert(receivablesProductEvents).values({
    orgId,
    event: "receivable_resolved",
    dedupeKey: `${orgId}:receivable_resolved:${invoiceId}`,
  }).onConflictDoNothing();
}
