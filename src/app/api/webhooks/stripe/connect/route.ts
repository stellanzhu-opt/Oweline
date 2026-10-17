import { NextRequest, NextResponse } from "next/server";
import { handleStripeEvent, type StripeEventInput } from "@/lib/stripe/events";
import { getStripeMode } from "@/lib/stripe/provider";

/**
 * Platform-level Connect webhook (live) / simulated event intake (mock).
 * Live: signature verified with STRIPE_CONNECT_WEBHOOK_SECRET, tenant routed by event.account.
 * Mock: JSON body {id, type, data} from the dev simulate buttons, same handler path.
 */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  let event: StripeEventInput;

  if (getStripeMode() === "live") {
    const sig = req.headers.get("stripe-signature");
    const secret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
    if (!sig || !secret) return NextResponse.json({ error: "missing signature config" }, { status: 400 });
    const { getStripe } = await import("@/lib/stripe/live");
    try {
      const verified = await getStripe().webhooks.constructEventAsync(raw, sig, secret);
      event = { id: verified.id, type: verified.type, account: (verified as { account?: string }).account ?? "", data: verified.data as unknown as StripeEventInput["data"] };
    } catch (e) {
      return NextResponse.json({ error: `signature verification failed: ${(e as Error).message}` }, { status: 400 });
    }
  } else {
    try {
      const parsed = JSON.parse(raw) as StripeEventInput;
      if (!parsed?.id || !parsed?.type || !parsed?.data) return NextResponse.json({ error: "invalid mock event" }, { status: 400 });
      event = parsed;
    } catch {
      return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
    }
  }

  const result = await handleStripeEvent(event);
  return NextResponse.json(result, { status: result.ok ? 200 : 422 });
}

