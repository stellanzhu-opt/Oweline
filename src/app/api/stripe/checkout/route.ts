import { NextRequest, NextResponse } from "next/server";
import { isLocalMockDeveloperMode } from "@/lib/stripe/mode";
import { getCurrentUser, hasRecentStepUp } from "@/lib/security/authz";
import { getOwnerOrgId, startSelfServeCheckout } from "@/lib/billing/checkout";
import { isCycle, isTier } from "@/lib/billing/catalog";
import { isSameOriginRequest, readCappedBody } from "@/lib/security/http";
import { checkoutAllowedForUser, CHECKOUT_DISABLED } from "@/lib/ops-switches";

/**
 * Programmatic checkout entry point. Only `tier` and `cycle` are accepted; the
 * product id is resolved server-side from the pricing catalog.
 */
export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const current = await getCurrentUser();
  if (!current) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!current.user.emailVerifiedAt) return NextResponse.json({ error: "email_unverified" }, { status: 403 });
  if (!checkoutAllowedForUser({ id: current.user.id, role: current.user.role })) {
    return NextResponse.json({ error: CHECKOUT_DISABLED }, { status: 403 });
  }
  if (!hasRecentStepUp(current)) return NextResponse.json({ error: "step_up_required" }, { status: 403 });

  let parsed: { tier?: unknown; cycle?: unknown };
  try {
    parsed = JSON.parse(await readCappedBody(req, 4096)) as { tier?: unknown; cycle?: unknown };
  } catch {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }
  if (!isTier(parsed.tier) || !isCycle(parsed.cycle)) {
    return NextResponse.json({ error: "invalid_selection" }, { status: 400 });
  }
  if (isLocalMockDeveloperMode()) return NextResponse.json({ url: null, mock: true });

  const orgId = await getOwnerOrgId(current.user.id);
  if (!orgId) return NextResponse.json({ error: "organization_missing" }, { status: 409 });
  const result = await startSelfServeCheckout({
    userId: current.user.id,
    orgId,
    tier: parsed.tier,
    cycle: parsed.cycle,
  });
  if (result.kind === "redirect") return NextResponse.json({ url: result.url });
  if (result.kind === "missing_price" || result.kind === "failed" || result.kind === "product_mismatch") {
    return NextResponse.json({ error: result.kind }, { status: 400 });
  }
  return NextResponse.json({ error: result.kind }, { status: 409 });
}
