import { headers } from "next/headers";

/**
 * Renders Cloudflare Turnstile using implicit rendering (class="cf-turnstile"),
 * so the token lands in a hidden `cf-turnstile-response` field with no client JS.
 * When no keys are configured locally, the widget renders nothing and the
 * server-side verifier bypasses the check.
 */
export async function TurnstileWidget({ action }: { action: string }) {
  const siteKey = process.env.TURNSTILE_SITE_KEY?.trim();
  const bypassed = process.env.NODE_ENV !== "production" && !process.env.TURNSTILE_SECRET?.trim();

  if (bypassed || !siteKey) {
    if (bypassed) {
      return (
        <p className="rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-[11px] text-warning">
          Local review: bot protection is disabled (no Turnstile keys configured).
        </p>
      );
    }
    return null;
  }

  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <>
      <script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js"
        async
        defer
        nonce={nonce}
      />
      <div className="cf-turnstile" data-sitekey={siteKey} data-action={action} />
    </>
  );
}
