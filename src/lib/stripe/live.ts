import Stripe from "stripe";
import { eq, and, lt } from "drizzle-orm";
import { db } from "@/db";
import { stripeConnections, invoices } from "@/db/schema";
import type { StripeProvider, HistoricalInvoice } from "./provider";
import { getAppUrl } from "@/lib/app-url";
import { decryptCredential, isByoConnection } from "./byo-key";
import type { DbExecutor } from "@/db/executor";
import { businessSendEnabled } from "@/lib/ops-switches";
import { getOrgTier } from "@/lib/plans/plan";
import { notifyOrg } from "@/lib/notify/dispatch";
import { disputeInvoiceId, invoicePaymentContext, stripePaymentFacts } from "./payment-context";
import { recordReconcileOutcome } from "./connection-sync";
import { applyStripeInvoiceProjection, ProjectionConflict, type InvoiceProjectionResult } from "./invoice-projection";
import { stripeLivemodeMatches } from "./mode";
import { paymentLedgerWriteEnabled, readPaymentLedgerSnapshot } from "./payment-ledger-snapshot";

export function getStripe(secretKey = process.env.STRIPE_SECRET_KEY, config?: Pick<Stripe.StripeConfig, "timeout" | "maxNetworkRetries">) {
  if (!secretKey) throw new Error("STRIPE_SECRET_KEY is required in live mode");
  return new Stripe(secretKey, { ...config, apiVersion: "2026-09-30.endive" });
}

/** Stripe metadata is a string map with nullable values; keep only usable pairs. */
function cleanMetadata(metadata: Stripe.Metadata | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!metadata) return out;
  for (const [key, value] of Object.entries(metadata)) {
    if (typeof value === "string" && value.length > 0) out[key] = value;
  }
  return out;
}

export interface ConnectionClient {
  stripe: Stripe;
  requestOptions: Stripe.RequestOptions;
}

/**
 * Resolves the Stripe client for a stored connection.
 *
 * Two credential shapes exist:
 * - OAuth (platform account): platform key + `Stripe-Account` header.
 * - BYO restricted key: the customer's own read-only key, scoped to their
 *   account; sending a `Stripe-Account` header would break permission checks.
 */
export function connectionClient(conn: {
  orgId: string;
  stripeAccountId: string | null;
  accessTokenEncrypted: string | null;
  scope: string | null;
}): ConnectionClient {
  const config = { timeout: 5000, maxNetworkRetries: 0 };
  if (isByoConnection(conn.scope)) {
    if (!conn.accessTokenEncrypted) throw new Error("Connection credential missing");
    return {
      stripe: getStripe(decryptCredential(conn.accessTokenEncrypted, conn.orgId), config),
      requestOptions: {},
    };
  }
  if (!conn.stripeAccountId) throw new Error("Connection not authorized");
  return { stripe: getStripe(undefined, config), requestOptions: { stripeAccount: conn.stripeAccountId } };
}

export function startOAuthUrl(state: string, callbackPath = "/api/stripe/oauth/callback"): string {
  const clientId = process.env.STRIPE_CLIENT_ID;
  if (!clientId) throw new Error("STRIPE_CLIENT_ID is required in live mode");
  const redirectUri = getAppUrl() + callbackPath;
  const params = new URLSearchParams({ response_type: "code", client_id: clientId, scope: "read_only", state, redirect_uri: redirectUri });
  return "https://connect.stripe.com/oauth/authorize?" + params.toString();
}

export async function exchangeCode(code: string): Promise<{ accountId: string; accessToken: string; scope: string }> {
  const stripe = getStripe();
  const resp = await stripe.oauth.token({ code, grant_type: "authorization_code" });
  if (!resp.stripe_user_id || !resp.access_token) throw new Error("Stripe OAuth exchange failed");
  return { accountId: resp.stripe_user_id, accessToken: resp.access_token, scope: resp.scope ?? "read_only" };
}

type StripeConnection = typeof stripeConnections.$inferSelect;
type ProjectionCommit = <T>(task: (tx: DbExecutor) => Promise<T>) => Promise<T>;
const SYNC_WINDOW_DAYS = 120;

export function isStripePermissionError(error: unknown): boolean {
  return error instanceof Stripe.errors.StripePermissionError
    || error instanceof Stripe.errors.StripeAuthenticationError;
}

export async function resolveStripeDisputeInvoice(connection: StripeConnection, disputeId: string): Promise<string | null> {
  const { stripe, requestOptions } = connectionClient(connection);
  const dispute = await stripe.disputes.retrieve(disputeId, {}, requestOptions);
  if (!stripeLivemodeMatches(dispute.livemode)) throw new Error("stripe_remote_mode_mismatch");
  return disputeInvoiceId(stripe, dispute as unknown as Record<string, unknown>, requestOptions);
}

export async function refreshStripeInvoice(
  connection: StripeConnection, stripeInvoiceId: string,
  options: { commit?: ProjectionCommit; eventType?: string; allowOutbound?: boolean; disputeId?: string; ledgerBackfill?: boolean } = {},
): Promise<InvoiceProjectionResult> {
  if (connection.status !== "active" || !connection.stripeAccountId) return { state: "skipped", reason: "inactive_connection" };
  const { stripe, requestOptions } = connectionClient(connection);
  const allowOutbound = options.allowOutbound
    ?? (businessSendEnabled() && (await getOrgTier(connection.orgId)).tier.outboundWebhooks);
  for (let attempt = 0; attempt < 3; attempt++) {
    // Capture the revision before remote I/O so a slow reader cannot overwrite a
    // committed projection. A loser reads Stripe again instead of replaying its copy.
    const [before] = await db.select({ version: invoices.stripeProjectionVersion }).from(invoices)
      .where(and(eq(invoices.connectionId, connection.id), eq(invoices.stripeInvoiceId, stripeInvoiceId)));
    const observedAt = new Date();
    const invoice = await stripe.invoices.retrieve(stripeInvoiceId, {}, requestOptions);
    if (!stripeLivemodeMatches(invoice.livemode)) throw new Error("stripe_remote_mode_mismatch");
    if (invoice.status === "draft") return { state: "skipped", reason: "invoice_draft" };
    if (!invoice.status || !invoice.customer) return { state: "partial", reason: "invoice_context_missing" };

    const stripeCustomerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer.id;
    let customer = typeof invoice.customer === "string" ? undefined : invoice.customer;
    let permissionLimited = false;
    if (!customer) {
      try {
        customer = await stripe.customers.retrieve(stripeCustomerId, {}, requestOptions);
      } catch (error) {
        if (!isStripePermissionError(error)) throw error;
        permissionLimited = true;
      }
    }
    const customerDetails = customer && !customer.deleted ? customer : undefined;
    const email = (invoice.customer_email || customerDetails?.email || "").trim().toLowerCase();
    const paymentContext = await invoicePaymentContext(stripe, invoice.id, requestOptions).catch((error: unknown) => {
      if (!isStripePermissionError(error)) throw error;
      permissionLimited = true;
      return null;
    });
    const ledgerSnapshot = paymentLedgerWriteEnabled()
      ? await readPaymentLedgerSnapshot({ stripe, requestOptions }, invoice) : undefined;
    const project = (tx: DbExecutor) => applyStripeInvoiceProjection(tx, {
      connection, invoice, paymentContext, permissionLimited, version: before?.version ?? null, allowOutbound,
      preserveExistingContact: !customer,
      eventType: options.eventType,
      disputeId: options.disputeId,
      ledgerSnapshot,
      ledgerBackfill: options.ledgerBackfill,
      observedAt,
      customer: {
        stripeCustomerId,
        email: email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : "",
        name: invoice.customer_name ?? customerDetails?.name ?? null,
        metadata: customerDetails ? cleanMetadata(customerDetails.metadata) : undefined,
      },
    });
    try {
      const result = options.commit ? await options.commit(project) : await db.transaction(project);
      if (result.notifyPaid && !options.ledgerBackfill) {
        const ledgerNote = result.ledgerComplete === true
          ? " Itemized payment evidence is available in the receivables workbench."
          : result.ledgerComplete === false ? " Itemized payment evidence is still being reconciled." : "";
        await notifyOrg(connection.orgId, "Oweline: invoice paid", `Stripe reports invoice ${invoice.id} as paid.${ledgerNote}`)
          .catch(() => console.error("[stripe] invoice paid notification failed", { connectionId: connection.id }));
      }
      return result;
    } catch (error) {
      if (!(error instanceof ProjectionConflict) || attempt === 2) throw error;
    }
  }
  throw new ProjectionConflict();
}

export const liveProvider: StripeProvider = {
  mode: "live",
  async reconcile(connectionId: string) {
    const startedAt = new Date();
    const [conn] = await db.select().from(stripeConnections).where(eq(stripeConnections.id, connectionId));
    if (!conn || conn.status !== "active" || !conn.stripeAccountId) throw new Error("Connection not active");
    const cutoff = new Date(startedAt.getTime() - SYNC_WINDOW_DAYS * 86_400_000);
    let synced = 0;
    const syncDetails = { missingRecipients: 0, incompleteInvoices: 0, syncedInvoices: 0 };
    let permissionLimited = false;
    try {
      const { stripe, requestOptions } = connectionClient(conn);
      const allowOutbound = businessSendEnabled() && (await getOrgTier(conn.orgId)).tier.outboundWebhooks;
      const seen = new Set<string>();
      const refresh = async (id: string) => {
        if (seen.has(id)) return;
        seen.add(id);
        try {
          const result = await refreshStripeInvoice(conn, id, { allowOutbound });
          if (result.reason === "stale_connection") throw new Error("stripe_connection_changed");
          if (result.state === "partial") {
            syncDetails.incompleteInvoices++;
            permissionLimited ||= result.reason === "permission_limited";
          }
          if (result.missingRecipient) syncDetails.missingRecipients++;
          if (result.state === "synced" || result.missingRecipient !== undefined) {
            synced++;
            syncDetails.syncedInvoices = synced;
          }
        } catch (error) {
          if (!isStripePermissionError(error)) throw error;
          syncDetails.incompleteInvoices++;
          permissionLimited = true;
        }
      };
      for (const status of ["open", "paid", "void", "uncollectible"] as const) {
        const created = status === "open" ? undefined : { gte: Math.floor(cutoff.getTime() / 1000) };
        for await (const invoice of stripe.invoices.list({ status, created, limit: 100 }, requestOptions)) {
          await refresh(invoice.id);
        }
      }
      const oldOpen = await db.select({ id: invoices.stripeInvoiceId }).from(invoices).where(and(
        eq(invoices.connectionId, connectionId), eq(invoices.status, "open"), lt(invoices.createdAtStripe, cutoff),
      ));
      for (const invoice of oldOpen) await refresh(invoice.id);
    } catch (error) {
      await recordReconcileOutcome(conn, isStripePermissionError(error) ? "permission_limited" : "failure", startedAt, syncDetails);
      throw error;
    }
    const syncStatus = permissionLimited ? "permission_limited" : syncDetails.incompleteInvoices ? "partial" : "complete";
    await recordReconcileOutcome(conn, syncStatus === "complete" ? "success" : syncStatus, startedAt, syncDetails);
    return { synced, syncStatus, syncDetails };
  },
  async getInvoiceStatus(connectionId: string, invoiceId: string) {
    const [conn] = await db.select().from(stripeConnections).where(eq(stripeConnections.id, connectionId)).limit(1);
    if (!conn || conn.status !== "active" || !conn.stripeAccountId) return null;
    const { stripe, requestOptions } = connectionClient(conn);
    const invoice = await stripe.invoices.retrieve(invoiceId, {}, requestOptions);
    if (!stripeLivemodeMatches(invoice.livemode)) return null;
    const context = await invoicePaymentContext(stripe, invoiceId, requestOptions);
    return { status: invoice.status ?? "unknown", disputeOpen: context.disputeOpen, current: {
      amountRemaining: invoice.amount_remaining,
      amountPaid: invoice.amount_paid,
      paidAt: invoice.status_transitions?.paid_at ? new Date(invoice.status_transitions.paid_at * 1000) : null,
      currency: invoice.currency,
      hostedUrl: invoice.hosted_invoice_url ?? null,
      stripePaymentContext: stripePaymentFacts(invoice, context),
    } };
  },
  /**
   * Live historical import: Stripe invoice list has no 30-day limit (only
   * events do), so we page through created-gte invoices. Failure context comes
   * from the invoice object itself, not the events API.
   */
  async fetchHistoricalInvoices(connectionId: string, sinceDays = 90): Promise<HistoricalInvoice[]> {
    const [conn] = await db.select().from(stripeConnections).where(eq(stripeConnections.id, connectionId));
    if (!conn) throw new Error("Connection not found");
    const { stripe, requestOptions } = connectionClient(conn);
    const out: HistoricalInvoice[] = [];
    const createdGte = Math.floor((Date.now() - sinceDays * 86_400_000) / 1000);
    for await (const inv of stripe.invoices.list({ created: { gte: createdGte }, limit: 100 }, requestOptions)) {
      let email = inv.customer_email ?? "";
      let name = inv.customer_name ?? null;
      if ((!email || !name) && inv.customer) {
        try {
          const customerId = typeof inv.customer === "string" ? inv.customer : inv.customer.id;
          const customer = await stripe.customers.retrieve(customerId, {}, requestOptions);
          if (!("deleted" in customer) || !customer.deleted) {
            email = email || customer.email || "";
            name = name || customer.name || null;
          }
        } catch {
          // Skip unrecoverable rows rather than importing an invalid recipient.
        }
      }
      if (!email.includes("@")) continue;
      // Prefer the newest payment_attempt failure code embedded on the invoice
      const paymentContext = inv.attempted && inv.status === "open"
        ? await invoicePaymentContext(stripe, inv.id, requestOptions)
        : null;
      out.push({
        stripeInvoiceId: inv.id,
        stripeCustomerId: typeof inv.customer === "string" ? inv.customer : null,
        customerEmail: email.toLowerCase(),
        customerName: name,
        amountDue: inv.amount_due,
        amountTotal: inv.total ?? inv.amount_due,
        amountRemaining: inv.amount_remaining ?? inv.amount_due,
        currency: inv.currency,
        status: inv.status as string,
        dueDate: new Date((inv.due_date ?? inv.created) * 1000),
        hostedUrl: inv.hosted_invoice_url ?? null,
        createdAtStripe: new Date(inv.created * 1000),
        declineCode: paymentContext?.declineCode ?? paymentContext?.failureCode ?? null,
      });
    }
    return out;
  },
};
