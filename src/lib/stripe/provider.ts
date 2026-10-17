export type StripeMode = "mock" | "live";

export interface StripeProvider {
  mode: StripeMode;
  reconcile(connectionId: string): Promise<{ synced: number }>;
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
