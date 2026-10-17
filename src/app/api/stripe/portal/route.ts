import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { getStripeMode } from "@/lib/stripe/provider";

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (getStripeMode() === "live") {
    const { getStripe } = await import("@/lib/stripe/live");
    const db = (await import("@/db")).db;
    const { sql } = await import("drizzle-orm");
    const res = await db.execute(sql`select stripe_customer_id from plans_billing where user_id = ${session.user!.id} limit 1`);
    const [conn] = res.rows as { stripe_customer_id: string | null }[];
    if (!conn?.stripe_customer_id) return NextResponse.json({ error: "no stripe customer" }, { status: 400 });
    const portal = await getStripe().billingPortal.sessions.create({
      customer: conn.stripe_customer_id,
      return_url: process.env.NEXT_PUBLIC_APP_URL + "/dashboard/billing",
    });
    return NextResponse.json({ url: portal.url });
  }
  return NextResponse.json({ url: null, mock: true });
}

