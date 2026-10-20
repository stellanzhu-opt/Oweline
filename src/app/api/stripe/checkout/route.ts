import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { getStripeMode } from "@/lib/stripe/provider";

const PRICE_ENV: Record<string, string | undefined> = {
  starter: "STRIPE_PRICE_STARTER",
  growth: "STRIPE_PRICE_GROWTH",
  scale: "STRIPE_PRICE_SCALE",
};

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { plan } = (await req.json()) as { plan: string };
  if (getStripeMode() === "live") {
    const priceId = PRICE_ENV[plan];
    if (!priceId) return NextResponse.json({ error: `Set ${PRICE_ENV[plan]} in env` }, { status: 400 });
    const { getStripe } = await import("@/lib/stripe/live");
    const stripeSession = await getStripe().checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      subscription_data: { metadata: { userId: session.user!.id! } },
      success_url: process.env.NEXT_PUBLIC_APP_URL + "/dashboard/billing?success=1",
      cancel_url: process.env.NEXT_PUBLIC_APP_URL + "/dashboard/billing?canceled=1",
      client_reference_id: session.user!.id!,
    });
    return NextResponse.json({ url: stripeSession.url });
  }
  return NextResponse.json({ url: null, mock: true });
}

