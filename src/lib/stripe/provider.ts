export type StripeMode = "mock" | "live";

/** Historical invoice row pulled from Stripe for the 90-day backfill. */
export interface HistoricalInvoice {
  stripeInvoiceId: string;
  stripeCustomerId: string | null;
  customerEmail: string;
  customerName: string | null;
  amountDue: number; // cents
  currency: string;
  status: string; // open | paid | void | uncollectible
  dueDate: Date;
  hostedUrl: string | null;
  createdAtStripe: Date;
  declineCode: string | null;
}

export interface StripeProvider {
  mode: StripeMode;
  reconcile(connectionId: string): Promise<{ synced: number }>;
  /** Last `sinceDays` days of invoice history (invoices list has no 30-day event limit). */
  fetchHistoricalInvoices(connectionId: string, sinceDays?: number): Promise<HistoricalInvoice[]>;
}

export function getStripeMode(): StripeMode {
  return process.env.STRIPE_MODE === "live" ? "live" : "mock";
}

export async function getProvider(): Promise<StripeProvider> {
  if (getStripeMode() === "live") {
    const mod = await import("./live");
    return mod.liveProvider;
  }
  const mod = await import("./mock");
  return mod.mockProvider;
}