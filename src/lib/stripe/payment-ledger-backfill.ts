import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { paymentLedgerCoverage, stripeConnections } from "@/db/schema";
import { activeConnectionSnapshot } from "./connection-sync";
import { connectionClient, refreshStripeInvoice } from "./live";
import { paymentLedgerWriteEnabled } from "./payment-ledger-snapshot";
import { providerKindForConnection } from "./provider";
import { recoveryCredentialFingerprint } from "./recovery-links";
import { stripeLivemodeMatches } from "./mode";

type Connection = typeof stripeConnections.$inferSelect;
const PAGE_SIZE = 10;
const SCAN_INTERVAL_MS = 6 * 60 * 60_000;

export async function advancePaymentLedgerBackfill(connection: Connection, deadline: number) {
  if (!paymentLedgerWriteEnabled() || Date.now() >= deadline || providerKindForConnection(connection) !== "live") return;
  const credentialsFingerprint = recoveryCredentialFingerprint(connection);
  const state = await db.transaction(async (tx) => {
    const [active] = await tx.select({ id: stripeConnections.id }).from(stripeConnections)
      .where(activeConnectionSnapshot(connection)).for("update");
    if (!active) return;
    const [current] = await tx.select().from(paymentLedgerCoverage)
      .where(eq(paymentLedgerCoverage.connectionId, connection.id)).limit(1);
    if (current?.credentialsFingerprint === credentialsFingerprint && current.scanStartedAt) return current;
    if (current?.credentialsFingerprint === credentialsFingerprint && !current.failureCode
      && current.lastCompleteAt && Date.now() - current.lastCompleteAt.getTime() < SCAN_INTERVAL_MS) return;
    const reset = current?.credentialsFingerprint !== credentialsFingerprint;
    const values = {
      connectionId: connection.id, orgId: connection.orgId, credentialsFingerprint, cursor: null, scanStartedAt: new Date(),
      lastCompleteAt: reset ? null : current?.lastCompleteAt ?? null,
      coveredThrough: reset ? null : current?.coveredThrough ?? null,
      failureCode: null,
    };
    const [started] = await tx.insert(paymentLedgerCoverage).values(values)
      .onConflictDoUpdate({ target: paymentLedgerCoverage.connectionId, set: values }).returning();
    return started;
  });
  if (!state?.scanStartedAt) return;
  const started = state.scanStartedAt;
  let cursor = state.cursor;
  let finished = false;
  let failureCode: string | null = null;

  try {
    const { stripe, requestOptions } = connectionClient(connection);
    const page = await stripe.invoices.list({
      limit: PAGE_SIZE, starting_after: cursor ?? undefined,
      created: { lte: Math.floor(started.getTime() / 1000) },
    }, requestOptions);
    for (const invoice of page.data) {
      if (Date.now() >= deadline) break;
      if (!stripeLivemodeMatches(invoice.livemode)) {
        failureCode = "invoice_mode_mismatch";
      } else if (invoice.status !== "draft") {
        try {
          const result = await refreshStripeInvoice(connection, invoice.id, { allowOutbound: false, ledgerBackfill: true });
          if (!result.ledgerComplete || result.state === "skipped") failureCode = "invoice_evidence_incomplete";
        } catch {
          failureCode = "invoice_refresh_failed";
        }
      }
      cursor = invoice.id;
    }
    finished = !page.has_more && (!page.data.length || cursor === page.data.at(-1)?.id);
    if (page.has_more && !page.data.length) failureCode = "invoice_page_incomplete";
  } catch {
    failureCode = "stripe_read_failed";
  }

  await db.transaction(async (tx) => {
    const [active] = await tx.select({ id: stripeConnections.id }).from(stripeConnections)
      .where(activeConnectionSnapshot(connection)).for("update");
    if (!active) return;
    const sameScan = and(eq(paymentLedgerCoverage.connectionId, connection.id),
      eq(paymentLedgerCoverage.credentialsFingerprint, credentialsFingerprint),
      eq(paymentLedgerCoverage.scanStartedAt, started),
      sql`${paymentLedgerCoverage.cursor} is not distinct from ${state.cursor}`);
    const [current] = await tx.select({ failureCode: paymentLedgerCoverage.failureCode })
      .from(paymentLedgerCoverage).where(sameScan);
    if (!current) return;
    const incomplete = failureCode ?? current.failureCode;
    await tx.update(paymentLedgerCoverage).set({
      cursor: finished ? null : cursor,
      scanStartedAt: finished ? null : started,
      ...(incomplete ? { lastCompleteAt: null, coveredThrough: null }
        : finished ? { lastCompleteAt: new Date(), coveredThrough: new Date(Math.floor(started.getTime() / 1000) * 1000) } : {}),
      failureCode: incomplete,
    }).where(sameScan);
    failureCode = incomplete;
  });
  return { connectionId: connection.id, finished, failureCode };
}
