import { isByoConnection } from "./byo-key";

export type StripeMode = "mock" | "live";

/** Historical invoice row pulled from Stripe for the 90-day backfill. */
export interface HistoricalInvoice {
  stripeInvoiceId: string;
  stripeCustomerId: string | null;
  customerEmail: string;
  customerName: string | null;
  amountDue: number; // cents
  amountTotal: number;
  amountRemaining: number;
  currency: string;
  status: string; // open | paid | void | uncollectible
  dueDate: Date;
  hostedUrl: string | null;
  createdAtStripe: Date;
  declineCode: string | null;
}

export interface StripeProvider {
  mode: StripeMode;
  reconcile(connectionId: string): Promise<{
    synced: number;
    syncStatus?: "complete" | "partial" | "permission_limited";
    syncDetails?: { missingRecipients: number; incompleteInvoices: number };
  }>;
  getInvoiceStatus(connectionId: string, invoiceId: string): Promise<{
    status: string; disputeOpen: boolean;
    current?: {
      amountRemaining: number;
      amountPaid?: number;
      paidAt?: Date | null;
      currency: string;
      hostedUrl: string | null;
      stripePaymentContext: Record<string, unknown>;
    };
  } | null>;
  /** Last `sinceDays` days of invoice history (invoices list has no 30-day event limit). */
  fetchHistoricalInvoices(connectionId: string, sinceDays?: number): Promise<HistoricalInvoice[]>;
}

export function getStripeMode(): StripeMode {
  return process.env.STRIPE_MODE === "live" ? "live" : "mock";
}

/**
 * Real Stripe data is required whenever the app runs in production, even if
 * STRIPE_MODE was left unset. Mock providers are a local-review fixture only.
 * Production BYO-Key connections therefore never fall back to seeded data.
 */
export function isLiveDataRequired(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.STRIPE_MODE === "live" || env.NODE_ENV === "production";
}

export async function getProvider(): Promise<StripeProvider> {
  if (isLiveDataRequired()) {
    const mod = await import("./live");
    return mod.liveProvider;
  }
  const mod = await import("./mock");
  return mod.mockProvider;
}

/**
 * BYO restricted keys always address the customer's real Stripe account, even
 * when the rest of the local application is running with mock fixtures.
 */
export function providerKindForConnection(connection: {
  scope: string | null | undefined;
}): StripeMode {
  return isByoConnection(connection.scope) || isLiveDataRequired()
    ? "live"
    : "mock";
}

export async function getProviderForConnection(connection: {
  scope: string | null | undefined;
}): Promise<StripeProvider> {
  if (providerKindForConnection(connection) === "live") {
    const mod = await import("./live");
    return mod.liveProvider;
  }
  const mod = await import("./mock");
  return mod.mockProvider;
}
