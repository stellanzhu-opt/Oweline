/** Canonical public origin used in emails, OAuth redirects and billing links. */
export function getAppUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "");
  if (configured) return configured;
  if (process.env.STRIPE_MODE === "live" || process.env.NODE_ENV === "production") {
    throw new Error("NEXT_PUBLIC_APP_URL is required in production/live mode");
  }
  return "http://localhost:3000";
}
