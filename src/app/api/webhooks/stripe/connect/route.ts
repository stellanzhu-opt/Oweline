import { NextRequest, NextResponse } from "next/server";
import { handleStripeEvent, type StripeEventInput } from "@/lib/stripe/events";
import { isLiveDataRequired } from "@/lib/stripe/provider";
import { readCappedBody } from "@/lib/security/http";
import { stripeLivemodeMatches } from "@/lib/stripe/mode";
import { db } from "@/db";
import { stripeConnections } from "@/db/schema";
import { eq } from "drizzle-orm";
import { decryptCredential } from "@/lib/stripe/byo-key";

/**
 * Tenant Stripe webhook (live) / simulated event intake (mock).
 *
 * Live: each merchant registers this URL on their own Stripe account. The
 * signature is verified with that tenant's own stored webhook secret (BYO-Key)
 * or the legacy shared STRIPE_CONNECT_WEBHOOK_SECRET. The unverified
 * `event.account` is used only to select the candidate secret; the event is
 * never processed before the signature check succeeds.
 *
 * Mock: JSON body {id, type, data} from the dev simulate buttons, same handler path.
 */
export async function POST(req: NextRequest) {
  const live = isLiveDataRequired();
  // Unsigned mock events are a local developer aid, never a production API.
  if (!live && process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "mock webhook disabled" }, { status: 404 });
  }
  let raw: string;
  try {
    raw = await readCappedBody(req, 1024 * 1024);
  } catch {
    return NextResponse.json({ error: "payload too large" }, { status: 413 });
  }
  let event: StripeEventInput;

  if (live) {
    const sig = req.headers.get("stripe-signature");
    if (!sig) return NextResponse.json({ error: "missing signature" }, { status: 400 });
    const secret = await resolveWebhookSecret(raw);
    if (!secret) return NextResponse.json({ error: "missing signature config" }, { status: 400 });
    const { getStripe } = await import("@/lib/stripe/live");
    try {
      const verified = await getStripe().webhooks.constructEventAsync(raw, sig, secret);
      event = {
        id: verified.id,
        type: verified.type,
        account: (verified as { account?: string }).account ?? "",
        source: "connect",
        livemode: verified.livemode,
        data: verified.data as unknown as StripeEventInput["data"],
      };
      if (!event.account || !stripeLivemodeMatches(event.livemode ?? false)) {
        return NextResponse.json({ error: "invalid connected account event" }, { status: 400 });
      }
    } catch {
      return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
    }
  } else {
    try {
      const parsed = JSON.parse(raw) as StripeEventInput;
      if (!parsed?.id || !parsed?.type || !parsed?.data) return NextResponse.json({ error: "invalid mock event" }, { status: 400 });
      event = { ...parsed, source: "connect", livemode: false };
    } catch {
      return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
    }
  }

  // Subscription billing belongs to the platform account. Accepting it here
  // would let a connected Stripe account alter another tenant's plan.
  if (event.type.startsWith("customer.subscription.") || event.type === "checkout.session.completed") {
    return NextResponse.json({ error: "billing events are platform-only" }, { status: 400 });
  }

  const result = await handleStripeEvent(event);
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}

/**
 * Selects the signing secret for the account named in the (still unverified)
 * payload. A forged account id only selects a different secret and then fails
 * verification, so this lookup cannot be used to bypass authentication.
 */
async function resolveWebhookSecret(raw: string): Promise<string | null> {
  let account: string | null = null;
  try {
    const parsed = JSON.parse(raw) as { account?: unknown };
    account = typeof parsed.account === "string" ? parsed.account : null;
  } catch {
    return null;
  }
  if (account) {
    const [conn] = await db
      .select({
        orgId: stripeConnections.orgId,
        webhookSecretEncrypted: stripeConnections.webhookSecretEncrypted,
      })
      .from(stripeConnections)
      .where(eq(stripeConnections.stripeAccountId, account))
      .limit(1);
    if (conn?.webhookSecretEncrypted) {
      try {
        return decryptCredential(conn.webhookSecretEncrypted, conn.orgId);
      } catch {
        return null;
      }
    }
  }
  return process.env.STRIPE_CONNECT_WEBHOOK_SECRET?.trim() || null;
}

