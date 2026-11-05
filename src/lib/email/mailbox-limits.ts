import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { mailboxConnections } from "@/db/schema";

export const OCCUPIED_MAILBOX_STATUSES = [
  "oauth_pending",
  "pending_validation",
  "active",
  "reauth_required",
  "provider_blocked",
] as const;

export async function countOccupiedMailboxConnections(
  orgId: string,
  provider?: string,
  excludeId?: string,
): Promise<number> {
  const [row] = await db.select({ count: sql<number>`count(*)::int` })
    .from(mailboxConnections)
    .where(and(
      eq(mailboxConnections.orgId, orgId),
      provider ? eq(mailboxConnections.provider, provider) : undefined,
      excludeId ? ne(mailboxConnections.id, excludeId) : undefined,
      inArray(mailboxConnections.status, OCCUPIED_MAILBOX_STATUSES),
    ));
  return Number(row?.count ?? 0);
}
