import { encrypt, decrypt } from "@/lib/crypto";

/**
 * BYO-Key (Bring Your Own Key) connections let a customer connect their own
 * Stripe account without Oweline holding a Stripe platform account.
 * The customer creates a *restricted* key with read-only scopes.
 */

export const MIN_RESTRICTED_KEY_LENGTH = 30;

export type ByoKeyRejection =
  | "empty"
  | "too_short"
  | "secret_key_rejected"
  | "not_restricted_key"
  | "live_key_not_allowed"
  | "test_key_not_allowed";

export type ByoKeyValidation = { ok: true } | { ok: false; reason: ByoKeyRejection };

export function isRestrictedKey(value: string): boolean {
  return /^rk_(live|test)_[A-Za-z0-9]+$/.test(value);
}

/** Never render a credential in full; the UI only ever shows this. */
export function maskSecret(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length < 8) return "••••";
  return `••••${trimmed.slice(-4)}`;
}

export function validateByoKey(
  raw: string,
  options: { expectedLivemode?: boolean } = {},
): ByoKeyValidation {
  const value = raw.trim();
  if (!value) return { ok: false, reason: "empty" };
  if (value.startsWith("sk_")) return { ok: false, reason: "secret_key_rejected" };
  if (value.startsWith("pk_")) return { ok: false, reason: "not_restricted_key" };
  if (value.length < MIN_RESTRICTED_KEY_LENGTH) return { ok: false, reason: "too_short" };
  if (!isRestrictedKey(value)) return { ok: false, reason: "not_restricted_key" };
  const keyIsLive = value.startsWith("rk_live_");
  if (options.expectedLivemode === false && keyIsLive) {
    return { ok: false, reason: "live_key_not_allowed" };
  }
  if (options.expectedLivemode === true && !keyIsLive) {
    return { ok: false, reason: "test_key_not_allowed" };
  }
  return { ok: true };
}

export function requiresWebhookSecret(value: string | undefined | null): boolean {
  return !value?.trim();
}

const BYO_SCOPE = "restricted_key:invoices_read,customers_read,charges_read";

export function byoScope(): string {
  return BYO_SCOPE;
}

export function encryptCredential(plaintext: string, orgId: string): string {
  return encrypt(plaintext, `${orgId}:stripe-credential`);
}

export function decryptCredential(payload: string, orgId: string): string {
  return decrypt(payload, `${orgId}:stripe-credential`);
}

export function isByoConnection(scope: string | null | undefined): boolean {
  return Boolean(scope?.startsWith("restricted_key"));
}

/** PostgreSQL and PGlite both use SQLSTATE 23505 for unique violations. */
export function isUniqueViolation(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 4; depth++) {
    if (
      typeof current === "object"
      && current !== null
      && "code" in current
      && (current as { code?: unknown }).code === "23505"
    ) {
      return true;
    }
    if (
      typeof current === "object"
      && current !== null
      && "cause" in current
    ) {
      current = (current as { cause?: unknown }).cause;
      continue;
    }
    break;
  }
  return false;
}
