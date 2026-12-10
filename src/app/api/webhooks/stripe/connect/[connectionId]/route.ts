import Stripe from "stripe";
import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { stripeConnections } from "@/db/schema";
import { readCappedBody } from "@/lib/security/http";
import { decryptCredential, isByoConnection } from "@/lib/stripe/byo-key";
import { receiveStripeMerchantWebhook } from "@/lib/stripe/merchant-webhook";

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
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(connectionId)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const [conn] = await db
    .select()
    .from(stripeConnections)
    .where(eq(stripeConnections.id, connectionId))
    .limit(1);

  // Unknown and inactive connections are indistinguishable to a prober.
  if (!conn || conn.status !== "active" || !isByoConnection(conn.scope)) {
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

  let verified: Stripe.Event;
  try {
    verified = await Stripe.webhooks.constructEventAsync(raw, signature, secret);
  } catch {
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }

  return receiveStripeMerchantWebhook(conn, verified, true);
}
