/**
 * Cloudflare Turnstile server-side verification.
 *
 * Local development without a secret bypasses the check so the app can be
 * reviewed without a Cloudflare account. The bypass is hard-gated on
 * NODE_ENV !== "production" and locked by a unit test.
 */

export interface TurnstileEnv {
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_EXPECTED_HOSTNAME?: string;
  NODE_ENV?: string;
}

export function turnstileSiteKey(env: TurnstileEnv = process.env): string | undefined {
  return env.TURNSTILE_SITE_KEY?.trim() || undefined;
}

export function isTurnstileBypassed(env: TurnstileEnv = process.env): boolean {
  return env.NODE_ENV !== "production" && !env.TURNSTILE_SECRET?.trim();
}

/**
 * Whether the page must wait for a real Turnstile token before it can submit.
 * A production deployment with a site key but no secret stays enabled so the
 * form fails closed instead of silently weakening bot protection.
 */
export function isTurnstileWidgetEnabled(env: TurnstileEnv = process.env): boolean {
  return Boolean(env.TURNSTILE_SITE_KEY?.trim()) && !isTurnstileBypassed(env);
}

export interface TurnstileResult {
  success?: boolean;
  action?: string;
  hostname?: string;
  "error-codes"?: string[];
}

export async function verifyTurnstile(
  token: string | null | undefined,
  action: string,
  options: {
    env?: TurnstileEnv;
    ip?: string;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<boolean> {
  const env = options.env ?? process.env;
  if (isTurnstileBypassed(env)) return true;

  const secret = env.TURNSTILE_SECRET?.trim();
  if (!secret) return false;
  if (!token || token.length === 0 || token.length > 2048) return false;

  const doFetch = options.fetchImpl ?? fetch;
  const body = new URLSearchParams({ secret, response: token });
  if (options.ip) body.set("remoteip", options.ip);

  try {
    const response = await doFetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return false;
    const result = (await response.json()) as TurnstileResult;
    if (result.success !== true) return false;
    if (result.action && result.action !== action) return false;
    const expectedHost = env.TURNSTILE_EXPECTED_HOSTNAME?.trim();
    if (expectedHost && result.hostname && result.hostname !== expectedHost) return false;
    return true;
  } catch {
    // Fail closed: a Turnstile outage must not silently disable bot protection.
    return false;
  }
}
