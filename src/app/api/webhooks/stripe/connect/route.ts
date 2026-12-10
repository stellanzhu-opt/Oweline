import Stripe from "stripe";
import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { stripeConnections } from "@/db/schema";
import { handleStripeEvent, type StripeEventInput } from "@/lib/stripe/events";
import { isLiveDataRequired } from "@/lib/stripe/provider";
import { readCappedBody } from "@/lib/security/http";
import { decryptCredential } from "@/lib/stripe/byo-key";
import { receiveStripeMerchantWebhook } from "@/lib/stripe/merchant-webhook";

/** An unverified account selects a candidate secret only. */
export async function POST(req: NextRequest) {
  let raw: string;
  try {
    raw = await readCappedBody(req, 1024 * 1024);
  } catch {
    return NextResponse.json({ error: "payload too large" }, { status: 413 });
  }
  if (!isLiveDataRequired()) return handleLocalMock(raw);

  const signature = req.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "missing signature" }, { status: 400 });
  let account: unknown;
  try {
    account = JSON.parse(raw)?.account;
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  if (typeof account !== "string" || !account) {
    return NextResponse.json({ error: "invalid connected account event" }, { status: 400 });
  }
  const [connection] = await db.select().from(stripeConnections).where(and(
    eq(stripeConnections.stripeAccountId, account), eq(stripeConnections.status, "active"),
  )).limit(1);
  if (!connection) return NextResponse.json({ error: "invalid connected account event" }, { status: 400 });
  let secret: string | undefined;
  try {
    secret = connection.webhookSecretEncrypted
      ? decryptCredential(connection.webhookSecretEncrypted, connection.orgId)
      : process.env.STRIPE_CONNECT_WEBHOOK_SECRET?.trim();
  } catch {
    return NextResponse.json({ error: "credential_unavailable" }, { status: 500 });
  }
  if (!secret) return NextResponse.json({ error: "missing signature config" }, { status: 400 });
  let verified: Stripe.Event;
  try {
    verified = await Stripe.webhooks.constructEventAsync(raw, signature, secret);
  } catch {
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }
  return receiveStripeMerchantWebhook(connection, verified, false);
}

async function handleLocalMock(raw: string) {
  let parsed: StripeEventInput;
  try {
    parsed = JSON.parse(raw) as StripeEventInput;
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  if (typeof parsed?.id !== "string" || typeof parsed?.type !== "string" || !parsed.data?.object) {
    return NextResponse.json({ error: "invalid mock event" }, { status: 400 });
  }
  if (parsed.type.startsWith("customer.subscription.") || parsed.type === "checkout.session.completed") {
    return NextResponse.json({ error: "billing events are platform-only" }, { status: 400 });
  }
  const result = await handleStripeEvent({
    id: parsed.id, type: parsed.type, account: parsed.account, data: parsed.data, source: "mock", livemode: false,
  });
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
