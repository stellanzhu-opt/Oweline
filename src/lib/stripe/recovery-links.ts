import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { invoices, orgs, recoveryLinks, stripeConnections } from "@/db/schema";
import { usableStripeHostedUrl } from "@/lib/email/templates";
import { hasLocalCollectionHold } from "@/lib/dunning/case-hold";
import { liveProvider } from "./live";
import { expectedStripeLivemode, isMockStripeMode } from "./mode";

export function recoveryCredentialFingerprint(connection: typeof stripeConnections.$inferSelect) {
  return createHash("sha256").update(JSON.stringify([
    connection.stripeAccountId, connection.scope, connection.accessTokenEncrypted,
  ])).digest("hex");
}

export function mayOpenRecoveryLink(invoice: Pick<typeof invoices.$inferSelect,
  "status" | "amountRemaining" | "disputeOpen" | "promisedPaymentDate">, now = new Date()) {
  return invoice.status === "open" && invoice.amountRemaining > 0 && !invoice.disputeOpen
    && (!invoice.promisedPaymentDate || invoice.promisedPaymentDate <= now);
}

async function getScopedInvoice(orgId: string, invoiceId: string) {
  const [row] = await db.select({ invoice: invoices, connection: stripeConnections, org: orgs })
    .from(invoices)
    .innerJoin(stripeConnections, eq(invoices.connectionId, stripeConnections.id))
    .innerJoin(orgs, eq(stripeConnections.orgId, orgs.id))
    .where(and(eq(invoices.id, invoiceId), eq(orgs.id, orgId))).limit(1);
  return row;
}

export async function getRecoveryLink(orgId: string, invoiceId: string) {
  if (isMockStripeMode() || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(invoiceId)) return null;
  const row = await getScopedInvoice(orgId, invoiceId);
  if (!row || !mayOpenRecoveryLink(row.invoice) || row.connection.status !== "active"
    || !row.connection.stripeAccountId || await hasLocalCollectionHold(row.invoice)) return null;

  const fingerprint = recoveryCredentialFingerprint(row.connection);
  const checkedAt = new Date();
  let remote;
  try {
    remote = await liveProvider.getInvoiceStatus(row.connection.id, row.invoice.stripeInvoiceId);
  } catch {
    return null;
  }
  if (!remote?.current || remote.status !== "open" || remote.disputeOpen !== false
    || remote.current.amountRemaining <= 0 || remote.current.currency !== row.invoice.currency) return null;

  const links = await db.select().from(recoveryLinks)
    .where(eq(recoveryLinks.connectionId, row.connection.id));
  const current = await getScopedInvoice(orgId, invoiceId);
  if (!current || current.connection.status !== "active" || !mayOpenRecoveryLink(current.invoice)
    || current.invoice.stripeProjectionVersion !== row.invoice.stripeProjectionVersion
    || recoveryCredentialFingerprint(current.connection) !== fingerprint
    || await hasLocalCollectionHold(current.invoice)) return null;

  const hosted = usableStripeHostedUrl({
    hostedUrl: remote.current.hostedUrl, dueDate: current.invoice.dueDate,
    hostedUrlExpiresAt: new Date(checkedAt.getTime() + 10 * 86_400_000),
  });
  if (hosted) return { kind: "hosted_invoice" as const, url: hosted };

  for (const kind of ["portal", "billing"] as const) {
    const link = links.find((candidate) => candidate.kind === kind
      && candidate.livemode === expectedStripeLivemode()
      && candidate.accountId === current.connection.stripeAccountId
      && candidate.credentialFingerprint === fingerprint
      && candidate.verifiedAt && candidate.verifiedAt.getTime() + 30 * 86_400_000 > Date.now());
    if (link) return { kind, url: link.url };
  }
  if (current.org.replyToVerifiedAt && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(current.org.replyToEmail)) {
    return { kind: "billing_contact" as const, url: `mailto:${encodeURIComponent(current.org.replyToEmail)}` };
  }
  return null;
}

export async function getReminderRecoveryLink(orgId: string, invoiceId: string) {
  const link = await getRecoveryLink(orgId, invoiceId);
  return link && link.kind !== "billing_contact" ? link : null;
}
