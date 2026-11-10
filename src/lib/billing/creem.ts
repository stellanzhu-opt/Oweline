import crypto from "node:crypto";
import {
  CATALOG,
  CYCLE_TO_CREEM_PERIOD,
  isCycle,
  isTier,
  type Cycle,
  type Tier,
} from "@/lib/billing/catalog";

/**
 * Creem is the merchant of record for Oweline subscriptions.
 * Reference: https://docs.creem.io
 * - auth: x-api-key
 * - checkout: POST /v1/checkouts
 * - products: GET /v1/products?product_id=...
 * - upgrades: POST /v1/subscriptions/{id}/upgrade
 * - webhooks: creem-signature HMAC-SHA256 hex
 *
 * Every tier/cycle pair is its own Creem product, so this module owns the
 * tier+cycle -> product-id mapping. Nothing here may be influenced by client
 * input beyond the two validated enums.
 */

type Env = Record<string, string | undefined>;

export const PRODUCT_ENV = {
  "starter:month": "CREEM_PRODUCT_STARTER_MONTH",
  "starter:quarter": "CREEM_PRODUCT_STARTER_QUARTER",
  "starter:year": "CREEM_PRODUCT_STARTER_YEAR",
  "growth:month": "CREEM_PRODUCT_GROWTH_MONTH",
  "growth:quarter": "CREEM_PRODUCT_GROWTH_QUARTER",
  "growth:year": "CREEM_PRODUCT_GROWTH_YEAR",
} as const;

export type ProductKey = keyof typeof PRODUCT_ENV;

export const PRODUCT_ENV_KEYS = Object.values(PRODUCT_ENV);

export function productKey(tier: Tier, cycle: Cycle): ProductKey {
  return `${tier}:${cycle}` as ProductKey;
}

export function productIdFor(tier: Tier, cycle: Cycle, env: Env = process.env): string | undefined {
  return env[PRODUCT_ENV[productKey(tier, cycle)]]?.trim() || undefined;
}

export function catalogEntryFromProductId(
  productId: string | null | undefined,
  env: Env = process.env,
): { tier: Tier; cycle: Cycle } | null {
  if (!productId) return null;
  for (const key of Object.keys(PRODUCT_ENV) as ProductKey[]) {
    if (env[PRODUCT_ENV[key]]?.trim() !== productId) continue;
    const [tier, cycle] = key.split(":") as [Tier, Cycle];
    if (!isTier(tier) || !isCycle(cycle)) return null;
    return { tier, cycle };
  }
  return null;
}

export function isCreemConfigured(env: Env = process.env): boolean {
  return Boolean(env.CREEM_API_KEY?.trim()) && PRODUCT_ENV_KEYS.every((key) => Boolean(env[key]?.trim()));
}

export type CreemEnvironment = "test" | "live";

const CREEM_TEST_API_BASE = "https://test-api.creem.io";
const CREEM_LIVE_API_BASE = "https://api.creem.io";

/**
 * The API key prefix is the source of truth for the Creem environment:
 * `creem_test_` may only talk to test-api.creem.io and `creem_` (live) may
 * only talk to api.creem.io. Live keys carry no `live_` marker. NODE_ENV is
 * deliberately not consulted: a staging
 * deployment can run with NODE_ENV=production and still use Creem test mode.
 */
export function creemEnvironment(env: Env = process.env): CreemEnvironment | null {
  const key = env.CREEM_API_KEY?.trim() ?? "";
  const keyEnvironment: CreemEnvironment | null = key.startsWith("creem_test_")
    ? "test"
    : key.startsWith("creem_")
      ? "live"
      : null;
  const base = creemApiBase(env);
  const baseEnvironment: CreemEnvironment | null = base === CREEM_TEST_API_BASE
    ? "test"
    : base === CREEM_LIVE_API_BASE
      ? "live"
      : null;
  if (!keyEnvironment || !baseEnvironment || keyEnvironment !== baseEnvironment) return null;
  return keyEnvironment;
}

/** Non-fatal configuration problems, surfaced by env validation and tests. */
export function creemConfigIssues(env: Env = process.env): string[] {
  const issues: string[] = [];
  const apiKey = env.CREEM_API_KEY?.trim();
  if (!apiKey) {
    issues.push("CREEM_API_KEY is required");
  } else if (!apiKey.startsWith("creem_test_") && !apiKey.startsWith("creem_")) {
    issues.push("CREEM_API_KEY must start with creem_test_ (test) or creem_ (live)");
  }
  for (const key of PRODUCT_ENV_KEYS) {
    if (!env[key]?.trim()) issues.push(`${key} is required`);
  }
  const seen = new Map<string, string>();
  for (const key of PRODUCT_ENV_KEYS) {
    const value = env[key]?.trim();
    if (!value) continue;
    const previous = seen.get(value);
    if (previous) issues.push(`${key} duplicates ${previous}; product ids must be unique`);
    else seen.set(value, key);
  }
  const base = creemApiBase(env);
  if (base !== CREEM_TEST_API_BASE && base !== CREEM_LIVE_API_BASE) {
    issues.push(`CREEM_API_BASE must be ${CREEM_TEST_API_BASE} or ${CREEM_LIVE_API_BASE}`);
  } else if (apiKey && creemEnvironment(env) === null) {
    const keyEnvironment = apiKey.startsWith("creem_test_") ? "test" : "live";
    issues.push(`CREEM_API_KEY (${keyEnvironment}) does not match CREEM_API_BASE`);
  }
  return issues;
}

export function creemApiBase(env: Env = process.env): string {
  return env.CREEM_API_BASE?.replace(/\/+$/, "") || "https://api.creem.io";
}

export function creemApiKey(env: Env = process.env): string | undefined {
  return env.CREEM_API_KEY?.trim() || undefined;
}

/** Timing-safe HMAC-SHA256 hex verification for the creem-signature header. */
export function verifyCreemSignature(
  rawBody: string,
  signature: string | null | undefined,
  secret: string | null | undefined,
): boolean {
  if (!signature || !secret) return false;
  const computed = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(computed, "hex");
  const b = Buffer.from(signature, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function creemRequest(
  path: string,
  init: { method: string; body?: unknown },
): Promise<{ ok: true; data: unknown } | { ok: false; detail: string }> {
  const apiKey = creemApiKey();
  if (!apiKey) return { ok: false, detail: "creem_not_configured" };
  // Fail closed on a key/base mismatch so a test key can never reach the live
  // API (or a live key reach test data) because an environment variable was
  // copied incorrectly.
  if (creemEnvironment() === null) return { ok: false, detail: "creem_environment_mismatch" };
  let res: Response;
  try {
    res = await fetch(`${creemApiBase()}${path}`, {
      method: init.method,
      headers: { "x-api-key": apiKey, "content-type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    return { ok: false, detail: "creem_unreachable" };
  }
  if (!res.ok) return { ok: false, detail: `creem_http_${res.status}` };
  try {
    return { ok: true, data: await res.json() };
  } catch {
    return { ok: false, detail: "creem_invalid_response" };
  }
}

export interface CreemCheckoutResponse {
  id: string;
  checkout_url: string;
}

export async function createCreemCheckout(input: {
  productId: string;
  requestId: string;
  metadata: Record<string, string>;
  successUrl: string;
}): Promise<{ ok: true; data: CreemCheckoutResponse } | { ok: false; detail: string }> {
  const result = await creemRequest("/v1/checkouts", {
    method: "POST",
    body: {
      product_id: input.productId,
      request_id: input.requestId,
      metadata: input.metadata,
      success_url: input.successUrl,
    },
  });
  if (!result.ok) return result;
  const data = result.data as Partial<CreemCheckoutResponse>;
  if (!data.id || !data.checkout_url) return { ok: false, detail: "creem_invalid_response" };
  return { ok: true, data: { id: data.id, checkout_url: data.checkout_url } };
}

/** The subset of a Creem product that matters for "displayed price = charged price". */
export interface CreemProduct {
  id: string;
  price: number;
  currency: string;
  billing_type: string;
  billing_period: string;
  status?: string;
}

export function productMatchesCatalog(
  product: CreemProduct,
  tier: Tier,
  cycle: Cycle,
): { ok: true } | { ok: false; detail: string } {
  const expectedPrice = CATALOG[tier][cycle];
  if (product.price !== expectedPrice) {
    return { ok: false, detail: `price_mismatch:${product.price}!=${expectedPrice}` };
  }
  if (product.currency?.toUpperCase() !== "USD") {
    return { ok: false, detail: `currency_mismatch:${product.currency}` };
  }
  if (product.billing_type !== "recurring") {
    return { ok: false, detail: `billing_type_mismatch:${product.billing_type}` };
  }
  const expectedPeriod = CYCLE_TO_CREEM_PERIOD[cycle];
  if (product.billing_period !== expectedPeriod) {
    return { ok: false, detail: `billing_period_mismatch:${product.billing_period}` };
  }
  if (product.status && product.status !== "active") {
    return { ok: false, detail: `product_inactive:${product.status}` };
  }
  return { ok: true };
}

const PRODUCT_CACHE_TTL_MS = 5 * 60_000;
const productCache = new Map<string, { product: CreemProduct | null; expiresAt: number }>();

async function fetchCreemProduct(productId: string): Promise<CreemProduct | null> {
  const cached = productCache.get(productId);
  if (cached && cached.expiresAt > Date.now()) return cached.product;
  const result = await creemRequest(`/v1/products?product_id=${encodeURIComponent(productId)}`, { method: "GET" });
  const product = result.ok && result.data && typeof result.data === "object"
    ? (result.data as CreemProduct)
    : null;
  productCache.set(productId, { product, expiresAt: Date.now() + PRODUCT_CACHE_TTL_MS });
  return product;
}

export function clearCreemProductCache(): void {
  productCache.clear();
}

/**
 * Verifies the configured product really charges what the pricing page shows.
 * Runs before every checkout so a mistyped product id or a dashboard price edit
 * cannot silently overcharge or undercharge.
 */
export async function verifyCreemProduct(
  tier: Tier,
  cycle: Cycle,
): Promise<{ ok: true; productId: string } | { ok: false; detail: string }> {
  const productId = productIdFor(tier, cycle);
  if (!productId) return { ok: false, detail: "missing_product" };
  const product = await fetchCreemProduct(productId);
  if (!product) return { ok: false, detail: "product_unavailable" };
  const match = productMatchesCatalog(product, tier, cycle);
  if (!match.ok) return { ok: false, detail: match.detail };
  return { ok: true, productId };
}

export type ProrationBehavior =
  | "proration-charge-immediately"
  | "proration-charge"
  | "proration-none";

/**
 * Changes an existing subscription's product. Never creates a second
 * subscription: upgrades and cycle changes both go through this endpoint.
 */
export async function upgradeCreemSubscription(input: {
  subscriptionId: string;
  productId: string;
  updateBehavior: ProrationBehavior;
}): Promise<{ ok: true } | { ok: false; detail: string }> {
  const result = await creemRequest(`/v1/subscriptions/${encodeURIComponent(input.subscriptionId)}/upgrade`, {
    method: "POST",
    body: { product_id: input.productId, update_behavior: input.updateBehavior },
  });
  return result.ok ? { ok: true } : { ok: false, detail: result.detail };
}

/**
 * Reads the authoritative subscription right after an upgrade so the new
 * entitlements are live before we redirect the customer, instead of waiting for
 * the webhook.
 */
export async function fetchCreemSubscription(
  subscriptionId: string,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; detail: string }> {
  const result = await creemRequest(`/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, { method: "GET" });
  if (!result.ok) return result;
  if (!result.data || typeof result.data !== "object") {
    return { ok: false, detail: "creem_invalid_response" };
  }
  return { ok: true, data: result.data as Record<string, unknown> };
}
