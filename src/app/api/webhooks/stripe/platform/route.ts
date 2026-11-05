import { NextRequest, NextResponse } from "next/server";
import { handleStripeEvent, type StripeEventInput } from "@/lib/stripe/events";
import { getStripeMode } from "@/lib/stripe/provider";
import { readCappedBody } from "@/lib/security/http";
import { stripeLivemodeMatches } from "@/lib/stripe/mode";

/**
 * Platform-account webhook for Oweline subscription billing.
 * Connect tenant events must use the separate /connect endpoint so an
 * attacker-controlled connected account cannot mutate billing rows.
 */
export async function POST(req: NextRequest) {
  if (getStripeMode() !== "live") {
    return NextResponse.json({ error: "platform webhook requires live mode" }, { status: 404 });
  }
  const sig = req.headers.get("stripe-signature");
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!sig || !secret) return NextResponse.json({ error: "missing signature config" }, { status: 400 });
  let raw: string;
  try {
    raw = await readCappedBody(req, 1024 * 1024);
  } catch {
    return NextResponse.json({ error: "payload too large" }, { status: 413 });
  }
  let event: StripeEventInput;
  try {
    const { getStripe } = await import("@/lib/stripe/live");
    const verified = await getStripe().webhooks.constructEventAsync(raw, sig, secret);
    event = {
      id: verified.id,
      type: verified.type,
      account: (verified as { account?: string }).account ?? "",
      source: "platform",
      livemode: verified.livemode,
      data: verified.data as unknown as StripeEventInput["data"],
    };
  } catch {
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }
  if (event.account || !stripeLivemodeMatches(event.livemode ?? false)) {
    return NextResponse.json({ error: "invalid platform event" }, { status: 400 });
  }
  if (!event.type.startsWith("customer.subscription.") && event.type !== "checkout.session.completed") {
    return NextResponse.json({ error: "unsupported platform event" }, { status: 400 });
  }
  const result = await handleStripeEvent(event);
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}
