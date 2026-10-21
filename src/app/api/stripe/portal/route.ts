import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { getStripeMode } from "@/lib/stripe/provider";
import { db } from "@/db";
import { plansBilling } from "@/db/schema";
import { eq } from "drizzle-orm";

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (getStripeMode() === "live") {
    const { getStripe } = await import("@/lib/stripe/live");
    // plans_billing stores the SUBSCRIPTION id; resolve its customer on the fly
    // (there is no stripe_customer_id column — querying one 500s the route).
    const [row] = await db
      .select({ stripeSubscriptionId: plansBilling.stripeSubscriptionId })
      .from(plansBilling)
      .where(eq(plansBilling.userId, session.user!.id!))
      .limit(1);
    if (!row?.stripeSubscriptionId) return NextResponse.json({ error: "no subscription" }, { status: 400 });
    const stripe = getStripe();
    const sub = await stripe.subscriptions.retrieve(row.stripeSubscriptionId);
    const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
    const portal = await stripe.billingPortal.sessions.create({
      customer,
      return_url: process.env.NEXT_PUBLIC_APP_URL + "/dashboard/billing",
    });
    return NextResponse.json({ url: portal.url });
  }
  return NextResponse.json({ url: null, mock: true });
}