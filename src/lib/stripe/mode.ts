/** Mock mode is the explicit local-review default; only `live` opts out. */
export function isMockStripeMode(mode: string | undefined = process.env.STRIPE_MODE): boolean {
  return mode !== "live";
}

/**
 * Demo credentials are a local-review convenience. They must never be exposed
 * by a production deployment, even if STRIPE_MODE was accidentally left unset
 * or set to `mock`.
 */
export function isDemoLoginAllowed(
  mode: string | undefined = process.env.STRIPE_MODE,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  return nodeEnv !== "production" && isMockStripeMode(mode);
}

/**
 * Simulated payment events and recovery actions are developer-only tools.
 * Page hiding is not an authorization boundary, so server actions use this
 * helper as well.
 */
export function isLocalMockDeveloperMode(
  mode: string | undefined = process.env.STRIPE_MODE,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  return nodeEnv !== "production" && isMockStripeMode(mode);
}

/**
 * Stripe test-mode webhooks use livemode=false. Production defaults to true,
 * while non-production live integrations must explicitly opt into the mode
 * they are testing. Comparing the signed event with this expected value avoids
 * both accepting live events in a test integration and rejecting valid test
 * events because the application happens to run in STRIPE_MODE=live.
 */
export function expectedStripeLivemode(
  configured: string | undefined = process.env.STRIPE_EXPECT_LIVEMODE,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  if (configured === "true") return true;
  if (configured === "false") return false;
  return nodeEnv === "production";
}

export function stripeLivemodeMatches(
  actual: boolean,
  configured: string | undefined = process.env.STRIPE_EXPECT_LIVEMODE,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  return actual === expectedStripeLivemode(configured, nodeEnv);
}
