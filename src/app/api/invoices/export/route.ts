import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { invoices, customers } from "@/db/schema";
import { eq, and, inArray, ilike, or } from "drizzle-orm";
import { orgs } from "@/db/schema";
import { toCsv } from "@/lib/csv";
import { daysBetween, stripeAmountDecimal } from "@/lib/utils";
import { getOrgConnectionIds } from "@/lib/org";
import { checkOrgAccess } from "@/lib/plans/entitlements";
import { getCurrentUser, hasRecentStepUp } from "@/lib/security/authz";

export async function GET(req: NextRequest) {
  const current = await getCurrentUser();
  if (!current) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!current.user.emailVerifiedAt) return NextResponse.json({ error: "email_unverified" }, { status: 403 });
  if (!hasRecentStepUp(current)) return NextResponse.json({ error: "step_up_required" }, { status: 403 });
  const [org] = await db.select().from(orgs).where(eq(orgs.ownerUserId, current.user.id)).limit(1);
  if (!org) return NextResponse.json({ error: "no org" }, { status: 404 });
  const access = await checkOrgAccess(org.id, "export");
  if (!access.allowed) return NextResponse.json({ error: "plan_required", reason: access.reason }, { status: 403 });
  const connIds = await getOrgConnectionIds(org.id);
  const status = req.nextUrl.searchParams.get("status");
  const connection = req.nextUrl.searchParams.get("connection");
  const currency = req.nextUrl.searchParams.get("currency");
  const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 100);
  const scopedConnections = connection ? connIds.filter((id) => id === connection) : connIds;
  const where = and(
    inArray(invoices.connectionId, scopedConnections),
    status && status !== "all" ? eq(invoices.status, status) : undefined,
    currency && /^[a-z]{3}$/.test(currency) ? eq(invoices.currency, currency) : undefined,
    q ? or(ilike(customers.name, `%${q}%`), ilike(customers.email, `%${q}%`), ilike(invoices.stripeInvoiceId, `%${q}%`)) : undefined,
  );
  const rows = await db
    .select({ inv: invoices, cust: customers })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(where);
  const csv = toCsv(
    ["invoice", "customer", "email", "amount_due", "currency", "status", "due_date", "days_overdue"],
    rows.map((r) => [
      r.inv.stripeInvoiceId,
      r.cust.name ?? "",
      r.inv.stripePaymentContext?.recipientMissing === true ? "" : r.cust.email,
      stripeAmountDecimal(r.inv.amountDue, r.inv.currency),
      r.inv.currency,
      r.inv.status,
      r.inv.dueDate.toISOString().slice(0, 10),
      r.inv.status === "open" ? Math.max(0, daysBetween(new Date(), r.inv.dueDate)) : 0,
    ])
  );
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv",
      "content-disposition": 'attachment; filename="invoices.csv"',
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
