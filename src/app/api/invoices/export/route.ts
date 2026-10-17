import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import { db } from "@/db";
import { invoices, customers } from "@/db/schema";
import { eq, and, inArray } from "drizzle-orm";
import { orgs, stripeConnections } from "@/db/schema";
import { toCsv } from "@/lib/csv";
import { daysBetween } from "@/lib/utils";

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const [org] = await db.select().from(orgs).where(eq(orgs.ownerUserId, session.user!.id!)).limit(1);
  if (!org) return NextResponse.json({ error: "no org" }, { status: 404 });
  const [conn] = await db.select().from(stripeConnections).where(eq(stripeConnections.orgId, org.id)).limit(1);
  const status = req.nextUrl.searchParams.get("status");
  const where = conn
    ? status && status !== "all"
      ? and(eq(invoices.connectionId, conn.id), eq(invoices.status, status))
      : eq(invoices.connectionId, conn.id)
    : inArray(invoices.id, []);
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
      r.cust.email,
      (r.inv.amountDue / 100).toFixed(2),
      r.inv.currency,
      r.inv.status,
      r.inv.dueDate.toISOString().slice(0, 10),
      r.inv.status === "open" ? Math.max(0, daysBetween(new Date(), r.inv.dueDate)) : 0,
    ])
  );
  return new NextResponse(csv, {
    headers: { "content-type": "text/csv", "content-disposition": 'attachment; filename="invoices.csv"' },
  });
}
