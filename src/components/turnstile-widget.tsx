import { headers } from "next/headers";
import { TurnstileWidgetClient } from "@/components/turnstile-widget-client";
import { isTurnstileBypassed, isTurnstileWidgetEnabled } from "@/lib/security/turnstile";

/**
 * Loads Cloudflare Turnstile once and delegates explicit rendering to the
 * client so auth forms can manage the short-lived, single-use token lifecycle.
 * When no keys are configured locally, the server-side verifier bypasses it.
 */
export async function TurnstileWidget({ action }: { action: string }) {
  const siteKey = process.env.TURNSTILE_SITE_KEY?.trim();
  const bypassed = isTurnstileBypassed();

  if (!isTurnstileWidgetEnabled()) {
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
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        async
        defer
        nonce={nonce}
      />
      <TurnstileWidgetClient siteKey={siteKey!} action={action} />
    </>
  );
}
