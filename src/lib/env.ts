import { creemConfigIssues } from "@/lib/billing/creem";

export interface EnvIssue {
  key: string;
  problem: string;
}

/**
 * Keys that must be present for a production deployment. Local development
 * stays zero-config; production misconfiguration must fail fast at boot via
 * src/instrumentation.ts instead of degrading silently at request time.
 */
const REQUIRED_PRODUCTION_KEYS = [
  "DATABASE_URL",
  "AUTH_SECRET",
  "NEXT_PUBLIC_APP_URL",
  "ENCRYPTION_KEY",
  "CREEM_API_KEY",
  "CREEM_WEBHOOK_SECRET",
  "CREEM_PRODUCT_STARTER_MONTH",
  "CREEM_PRODUCT_STARTER_QUARTER",
  "CREEM_PRODUCT_STARTER_YEAR",
  "CREEM_PRODUCT_GROWTH_MONTH",
  "CREEM_PRODUCT_GROWTH_QUARTER",
  "CREEM_PRODUCT_GROWTH_YEAR",
  "RESEND_API_KEY",
  "RESEND_MODE",
  "RESEND_FROM",
  "AUTH_FROM",
  "AUTH_RESEND_API_KEY",
  "TURNSTILE_SITE_KEY",
  "TURNSTILE_SECRET",
  "AUTH_MAIL_DAILY_BUDGET",
  "CRON_SECRET",
] as const;

const CREEM_PRODUCT_KEYS = [
  "CREEM_PRODUCT_STARTER_MONTH",
  "CREEM_PRODUCT_STARTER_QUARTER",
  "CREEM_PRODUCT_STARTER_YEAR",
  "CREEM_PRODUCT_GROWTH_MONTH",
  "CREEM_PRODUCT_GROWTH_QUARTER",
  "CREEM_PRODUCT_GROWTH_YEAR",
] as const;

const MIN_ENCRYPTION_KEY_BYTES = 32;
const MIN_AUTH_SECRET_BYTES = 16;

export function productionEnvIssues(
  env: Record<string, string | undefined> = process.env,
): EnvIssue[] {
  if (env.NODE_ENV !== "production") return [];
  const issues: EnvIssue[] = [];

  for (const key of REQUIRED_PRODUCTION_KEYS) {
    if (!env[key]?.trim()) {
      issues.push({ key, problem: "is required in production but missing or empty" });
    }
  }

  const appUrl = env.NEXT_PUBLIC_APP_URL;
  if (appUrl && !/^https:\/\/[^\s]+$/i.test(appUrl.replace(/\/+$/, ""))) {
    issues.push({ key: "NEXT_PUBLIC_APP_URL", problem: "must be an https:// origin in production" });
  }

  const encryptionKey = env.ENCRYPTION_KEY;
  if (encryptionKey && Buffer.byteLength(encryptionKey, "utf8") < MIN_ENCRYPTION_KEY_BYTES) {
    issues.push({
      key: "ENCRYPTION_KEY",
      problem: `must be at least ${MIN_ENCRYPTION_KEY_BYTES} bytes`,
    });
  }

  const authSecret = env.AUTH_SECRET;
  if (authSecret && Buffer.byteLength(authSecret, "utf8") < MIN_AUTH_SECRET_BYTES) {
    issues.push({ key: "AUTH_SECRET", problem: `must be at least ${MIN_AUTH_SECRET_BYTES} bytes` });
  }

  const mailBudget = env.AUTH_MAIL_DAILY_BUDGET;
  if (mailBudget) {
    const parsed = Number(mailBudget);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      issues.push({ key: "AUTH_MAIL_DAILY_BUDGET", problem: "must be a positive integer" });
    }
  }

  const authMailMode = env.AUTH_MAIL_MODE?.trim().toLowerCase();
  if (authMailMode && authMailMode !== "mock" && authMailMode !== "live") {
    issues.push({ key: "AUTH_MAIL_MODE", problem: 'must be "mock" or "live" when set' });
  }
  if (authMailMode === "mock") {
    issues.push({ key: "AUTH_MAIL_MODE", problem: "cannot be mock in production" });
  }

  const livemode = env.STRIPE_EXPECT_LIVEMODE;
  if (livemode && livemode !== "true" && livemode !== "false") {
    issues.push({ key: "STRIPE_EXPECT_LIVEMODE", problem: 'must be "true" or "false" when set' });
  }

  if (env.GMAIL_SEND_ENABLED === "true") {
    for (const key of ["GMAIL_OAUTH_CLIENT_ID", "GMAIL_OAUTH_CLIENT_SECRET", "GMAIL_SEND_MODE"]) {
      if (!env[key]?.trim()) {
        issues.push({ key, problem: "is required when GMAIL_SEND_ENABLED=true" });
      }
    }
    if (env.GMAIL_SEND_MODE && env.GMAIL_SEND_MODE !== "live") {
      issues.push({ key: "GMAIL_SEND_MODE", problem: 'must be "live" in production' });
    }
  }

  if (env.GRAPH_SEND_ENABLED === "true") {
    for (const key of [
      "GRAPH_OAUTH_CLIENT_ID",
      "GRAPH_OAUTH_CLIENT_SECRET",
      "GRAPH_SEND_MODE",
    ]) {
      if (!env[key]?.trim()) {
        issues.push({ key, problem: "is required when GRAPH_SEND_ENABLED=true" });
      }
    }
    if (env.GRAPH_SEND_MODE && env.GRAPH_SEND_MODE !== "live") {
      issues.push({ key: "GRAPH_SEND_MODE", problem: 'must be "live" in production' });
    }
  }

  if (env.SMTP_SEND_ENABLED === "true" && env.SMTP_SEND_MODE !== "live") {
    issues.push({ key: "SMTP_SEND_MODE", problem: 'must be "live" when SMTP_SEND_ENABLED=true' });
  }

  if (env.BYO_ESP_ENABLED === "true" && env.BYO_ESP_SEND_MODE !== "live") {
    issues.push({ key: "BYO_ESP_SEND_MODE", problem: 'must be "live" when BYO_ESP_ENABLED=true' });
  }

  for (const key of ["PUBLIC_CHECKOUT_ENABLED", "BUSINESS_SEND_ENABLED"] as const) {
    const raw = env[key]?.trim().toLowerCase();
    if (raw && !["true", "false", "1", "0", "on", "off"].includes(raw)) {
      issues.push({ key, problem: "must be true/false/on/off when set" });
    }
  }

  // Business sending needs a verified sending domain plus its webhook signing
  // key. During the Creem review window BUSINESS_SEND_ENABLED stays off, so a
  // deployment that only sends authentication mail must still be able to boot.
  const businessSending = ["true", "1", "on"].includes(
    (env.BUSINESS_SEND_ENABLED ?? "").trim().toLowerCase(),
  );
  if (businessSending) {
    for (const key of [
      "RESEND_DOMAIN_API_KEY",
      "RESEND_DOMAIN_REGION",
      "RESEND_WEBHOOK_SECRET",
    ] as const) {
      if (!env[key]?.trim()) {
        issues.push({ key, problem: "is required when BUSINESS_SEND_ENABLED=true" });
      }
    }
  }

  const authUrl = env.AUTH_URL?.trim();
  if (authUrl && !/^https:\/\/[^\s]+$/i.test(authUrl.replace(/\/+$/, ""))) {
    issues.push({ key: "AUTH_URL", problem: "must be an https:// origin when set" });
  }

  if (env.RESEND_MODE && env.RESEND_MODE !== "live" && env.RESEND_MODE !== "mock") {
    issues.push({ key: "RESEND_MODE", problem: 'must be "mock" or "live" when set' });
  }
  if (env.RESEND_MODE === "mock") {
    issues.push({ key: "RESEND_MODE", problem: "cannot be mock in production" });
  }

  // Six distinct Creem products back the pricing catalog. A duplicate id would
  // silently sell one plan under another plan's name.
  const seenProducts = new Map<string, string>();
  for (const key of CREEM_PRODUCT_KEYS) {
    const value = env[key]?.trim();
    if (!value) continue;
    const previous = seenProducts.get(value);
    if (previous) {
      issues.push({ key, problem: `duplicates ${previous}; product ids must be unique` });
    } else {
      seenProducts.set(value, key);
    }
  }

  // Creem's test and live APIs are isolated. The key prefix and API base must
  // agree even when NODE_ENV=production (staging deployments use the test API).
  for (const problem of creemConfigIssues(env)) {
    if (problem.startsWith("CREEM_API_KEY must start")) {
      issues.push({ key: "CREEM_API_KEY", problem });
    } else if (problem.startsWith("CREEM_API_BASE")) {
      issues.push({ key: "CREEM_API_BASE", problem });
    } else if (problem.includes("does not match CREEM_API_BASE")) {
      issues.push({ key: "CREEM_API_KEY", problem });
    }
  }

  return issues;
}

export function formatEnvIssues(issues: EnvIssue[]): string {
  return issues.map((issue) => `${issue.key}: ${issue.problem}`).join("; ");
}

