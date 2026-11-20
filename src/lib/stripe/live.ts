import Stripe from "stripe";
import { eq, and, lt } from "drizzle-orm";
import { db } from "@/db";
import { stripeConnections, invoices, customers } from "@/db/schema";
import type { StripeProvider, HistoricalInvoice } from "./provider";
import { getAppUrl } from "@/lib/app-url";
import { decryptCredential, isByoConnection } from "./byo-key";
import { invoiceDueDate } from "@/lib/dunning/business-safety";
import { invoicePaymentContext } from "./payment-context";
import { settleTerminalInvoice } from "./terminal-invoice";

export function getStripe(secretKey = process.env.STRIPE_SECRET_KEY) {
  if (!secretKey) throw new Error("STRIPE_SECRET_KEY is required in live mode");
  return new Stripe(secretKey);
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
  if (isByoConnection(conn.scope)) {
    if (!conn.accessTokenEncrypted) throw new Error("Connection credential missing");
    return {
      stripe: new Stripe(decryptCredential(conn.accessTokenEncrypted, conn.orgId)),
      requestOptions: {},
    };
  }
  if (!conn.stripeAccountId) throw new Error("Connection not authorized");
  return { stripe: getStripe(), requestOptions: { stripeAccount: conn.stripeAccountId } };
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

export const liveProvider: StripeProvider = {
  mode: "live",
  async reconcile(connectionId: string) {
    const [conn] = await db.select().from(stripeConnections).where(eq(stripeConnections.id, connectionId));
    if (!conn) throw new Error("Connection not found");
    const { stripe, requestOptions: requestOptionsWithToken } = connectionClient(conn);
    let synced = 0;
    const statuses = ["open", "paid", "void", "uncollectible"] as const;
    for (const status of statuses) {
      const created = status === "open" ? undefined : { gte: Math.floor((Date.now() - 120 * 86_400_000) / 1000) };
      for await (const inv of stripe.invoices.list({ status, created, limit: 100 }, requestOptionsWithToken)) {
      const [existing] = await db.select().from(invoices).where(eq(invoices.stripeInvoiceId, inv.id));
      if (existing && existing.connectionId !== connectionId) throw new Error("Invoice belongs to a different connection");
      if (!inv.customer) continue;
      const customerIdValue = typeof inv.customer === "string" ? inv.customer : inv.customer.id;
      let customerEmail = inv.customer_email ?? null;
      let customerName = inv.customer_name ?? null;
      let customerMetadata: Record<string, string> = {};
      if (!customerEmail || !customerName) {
        try {
          const customer = await stripe.customers.retrieve(customerIdValue, {}, requestOptionsWithToken);
          if (!("deleted" in customer) || !customer.deleted) {
            customerEmail = customerEmail ?? customer.email ?? null;
            customerName = customerName ?? customer.name ?? null;
            customerMetadata = cleanMetadata(customer.metadata);
          }
        } catch {
          // A customer lookup is best-effort; an invoice without a real
          // recipient is not safe to chase and must not become unknown@customer.
        }
      } else {
        // Metadata is only available on the customer object, so fetch it when
        // the invoice already carries an email/name.
        try {
          const customer = await stripe.customers.retrieve(customerIdValue, {}, requestOptionsWithToken);
          if (!("deleted" in customer) || !customer.deleted) {
            customerMetadata = cleanMetadata(customer.metadata);
          }
        } catch {
          // Best effort: segmentation simply won't match on this customer.
        }
      }
      if (!customerEmail?.includes("@")) continue;
      const [cust] = await db
        .insert(customers)
        .values({
          connectionId,
          stripeCustomerId: customerIdValue,
          email: customerEmail.toLowerCase(),
          name: customerName,
          metadata: customerMetadata,
        })
        .onConflictDoUpdate({
          target: [customers.connectionId, customers.stripeCustomerId],
          set: { email: customerEmail.toLowerCase(), name: customerName, metadata: customerMetadata },
        })
        .returning({ id: customers.id });
      const customerId = cust?.id;
      if (!customerId) continue;
      if (!existing) {
        // Invoices without a customer cannot be chased (no recipient); skip
        // instead of inserting an invalid empty-uuid customer reference.
        await db.insert(invoices).values({
          connectionId,
          stripeInvoiceId: inv.id,
          customerId,
          amountDue: inv.amount_due,
          amountTotal: inv.total ?? inv.amount_due,
          amountRemaining: inv.amount_remaining ?? inv.amount_due,
          amountPaid: inv.amount_paid ?? 0,
          currency: inv.currency ?? "usd",
          status: inv.status ?? status,
          dueDate: invoiceDueDate(inv),
          hostedUrl: inv.hosted_invoice_url ?? null,
          paidAt: inv.status_transitions?.paid_at ? new Date(inv.status_transitions.paid_at * 1000) : null,
          createdAtStripe: new Date(inv.created * 1000),
        });
        synced++;
      } else {
        await db
          .update(invoices)
          .set({
            customerId,
            amountDue: inv.amount_due,
            amountTotal: inv.total ?? inv.amount_due,
            amountRemaining: inv.amount_remaining ?? inv.amount_due,
            amountPaid: inv.amount_paid ?? 0,
            currency: inv.currency ?? "usd",
            status: inv.status ?? status,
            dueDate: invoiceDueDate(inv),
            hostedUrl: inv.hosted_invoice_url ?? null,
            paidAt: inv.status_transitions?.paid_at ? new Date(inv.status_transitions.paid_at * 1000) : null,
            createdAtStripe: new Date(inv.created * 1000),
          })
          .where(eq(invoices.id, existing.id));
        synced++;
      }
      if (["paid", "void", "uncollectible"].includes(inv.status ?? "")) {
        const [local] = await db.select({ id: invoices.id }).from(invoices).where(and(eq(invoices.connectionId, connectionId), eq(invoices.stripeInvoiceId, inv.id))).limit(1);
        if (local) await settleTerminalInvoice(local.id, inv.status!, inv.status_transitions?.paid_at ? new Date(inv.status_transitions.paid_at * 1000) : null);
      }
      }
    }
    // Fetch old locally-open debt individually; a recent-created filter alone
    // misses settlements of old invoices, while a full history scan is unbounded.
    const oldOpen = await db.select().from(invoices).where(and(eq(invoices.connectionId, connectionId), eq(invoices.status, "open"), lt(invoices.createdAtStripe, new Date(Date.now() - 120 * 86_400_000))));
    for (const local of oldOpen) {
      const remote = await stripe.invoices.retrieve(local.stripeInvoiceId, {}, requestOptionsWithToken);
      if (!["paid", "void", "uncollectible"].includes(remote.status ?? "")) continue;
      const paidAt = remote.status_transitions?.paid_at ? new Date(remote.status_transitions.paid_at * 1000) : null;
      await db.update(invoices).set({ status: remote.status!, amountRemaining: remote.amount_remaining, amountPaid: remote.amount_paid, paidAt }).where(and(eq(invoices.id, local.id), eq(invoices.connectionId, connectionId)));
      await settleTerminalInvoice(local.id, remote.status!, paidAt);
      synced++;
    }
    await db.update(stripeConnections).set({ lastSyncAt: new Date() }).where(and(eq(stripeConnections.id, connectionId)));
    return { synced };
  },
  async getInvoiceStatus(connectionId: string, invoiceId: string) {
    const [conn] = await db.select().from(stripeConnections).where(eq(stripeConnections.id, connectionId)).limit(1);
    if (!conn) return null;
    const { stripe, requestOptions } = connectionClient(conn);
    const invoice = await stripe.invoices.retrieve(invoiceId, {}, requestOptions);
    const { disputeOpen } = await invoicePaymentContext(stripe, invoiceId, requestOptions);
    return { status: invoice.status ?? "unknown", disputeOpen };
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
      const { declineCode } = inv.attempted && inv.status === "open"
        ? await invoicePaymentContext(stripe, inv.id, requestOptions)
        : { declineCode: null };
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
        declineCode: declineCode ?? null,
      });
    }
    return out;
  },
};
