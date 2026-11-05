import { NextResponse } from "next/server";
import { db } from "@/db";
import { plansBilling } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getAppUrl } from "@/lib/app-url";
import { getCurrentUser, hasRecentStepUp } from "@/lib/security/authz";
import { isSameOriginRequest } from "@/lib/security/http";
import { creemApiBase, creemApiKey } from "@/lib/billing/creem";

/**
 * Creem merchant-of-record customer portal. Creem owns the subscription
 * lifecycle, so we never mirror or edit it locally: we only ask Creem for a
 * self-service link scoped to the customer id recorded by their webhooks.
 */
export async function POST(req: Request) {
  if (!isSameOriginRequest(req)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const current = await getCurrentUser();
  if (!current) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!current.user.emailVerifiedAt) return NextResponse.json({ error: "email_unverified" }, { status: 403 });
  if (!hasRecentStepUp(current)) return NextResponse.json({ error: "step_up_required" }, { status: 403 });

  const [row] = await db
    .select({ customerId: plansBilling.stripeCustomerId })
    .from(plansBilling)
    .where(eq(plansBilling.userId, current.user.id))
    .limit(1);

  const apiKey = creemApiKey();
  if (!row?.customerId || !apiKey) {
    return NextResponse.redirect(new URL("/dashboard/billing?error=no_subscription", getAppUrl()));
  }

  let res: Response;
  try {
    res = await fetch(`${creemApiBase()}/v1/customers/billing`, {
      method: "POST",
      headers: { "x-api-key": apiKey, "content-type": "application/json" },
      body: JSON.stringify({ customer_id: row.customerId }),
    });
  } catch {
    return NextResponse.redirect(new URL("/dashboard/billing?error=portal_unreachable", getAppUrl()));
  }
  if (!res.ok) {
    return NextResponse.redirect(new URL("/dashboard/billing?error=portal_failed", getAppUrl()));
  }
  const data = (await res.json()) as { customer_portal_link?: unknown };
  const link = typeof data.customer_portal_link === "string" ? data.customer_portal_link : null;
  if (!link) {
    return NextResponse.redirect(new URL("/dashboard/billing?error=portal_failed", getAppUrl()));
  }
  // Only follow an https link to Creem's own host; never a client-controlled URL.
  let target: URL;
  try {
    target = new URL(link);
  } catch {
    return NextResponse.redirect(new URL("/dashboard/billing?error=portal_failed", getAppUrl()));
  }
  if (target.protocol !== "https:") {
    return NextResponse.redirect(new URL("/dashboard/billing?error=portal_failed", getAppUrl()));
  }
  return NextResponse.redirect(target.toString());
}
