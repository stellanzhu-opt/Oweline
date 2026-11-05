import Stripe from "stripe";
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { stripeConnections } from "@/db/schema";
import { handleStripeEvent, type StripeEventInput } from "@/lib/stripe/events";
import { readCappedBody } from "@/lib/security/http";
import { decryptCredential } from "@/lib/stripe/byo-key";
import { stripeLivemodeMatches } from "@/lib/stripe/mode";

/**
 * Tenant-scoped Stripe webhook for BYO-Key connections.
 *
 * A merchant-owned webhook endpoint (created in their own Stripe Dashboard)
 * delivers events without `event.account`. The connection id in the path
 * identifies the tenant, and the per-connection signing secret is the actual
 * authentication boundary: the payload is never processed until the signature
 * verifies with that tenant's stored secret.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ connectionId: string }> },
) {
  const { connectionId } = await params;
  const [conn] = await db
    .select({
      id: stripeConnections.id,
      orgId: stripeConnections.orgId,
      status: stripeConnections.status,
      webhookSecretEncrypted: stripeConnections.webhookSecretEncrypted,
    })
    .from(stripeConnections)
    .where(eq(stripeConnections.id, connectionId))
    .limit(1);

  // Unknown and inactive connections are indistinguishable to a prober.
  if (!conn || conn.status !== "active") {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (!conn.webhookSecretEncrypted) {
    return NextResponse.json({ error: "webhook secret not configured" }, { status: 400 });
  }

  const signature = req.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "missing signature" }, { status: 400 });

  let raw: string;
  try {
    raw = await readCappedBody(req, 1024 * 1024);
  } catch {
    return NextResponse.json({ error: "payload too large" }, { status: 413 });
  }

  let secret: string;
  try {
    secret = decryptCredential(conn.webhookSecretEncrypted, conn.orgId);
  } catch {
    return NextResponse.json({ error: "credential_unavailable" }, { status: 500 });
  }

  let event: StripeEventInput;
  try {
    const verified = await Stripe.webhooks.constructEventAsync(raw, signature, secret);
    event = {
      id: verified.id,
      type: verified.type,
      account: (verified as { account?: string }).account ?? "",
      source: "connect",
      livemode: verified.livemode,
      boundConnectionId: conn.id,
      data: verified.data as unknown as StripeEventInput["data"],
    };
  } catch {
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }

  if (!stripeLivemodeMatches(event.livemode ?? false)) {
    return NextResponse.json({ error: "livemode_mismatch" }, { status: 400 });
  }
  if (event.type.startsWith("customer.subscription.") || event.type === "checkout.session.completed") {
    return NextResponse.json({ error: "billing events are platform-only" }, { status: 400 });
  }

  const result = await handleStripeEvent(event);
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
