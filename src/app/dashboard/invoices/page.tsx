import Link from "next/link";
import { getReadyDb, db } from "@/db";
import { invoices, customers } from "@/db/schema";
import { eq, desc } from "drizzle-orm";
import { formatUsd, daysBetween } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle, Table, Th, Td, Badge } from "@/components/ui";

export const dynamic = "force-dynamic";

const FILTERS = [
  { value: "", label: "All" },
  { value: "open", label: "Open" },
  { value: "paid", label: "Paid" },
  { value: "void", label: "Void" },
  { value: "uncollectible", label: "Uncollectible" },
];

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const status = sp.status && ["open", "paid", "void", "uncollectible"].includes(sp.status) ? sp.status : undefined;

  const rows = await db
    .select({ inv: invoices, cust: customers })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(status ? eq(invoices.status, status) : undefined)
    .orderBy(desc(invoices.dueDate))
    .limit(100);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Invoices</h1>
          <p className="text-sm text-gray-500">Every invoice pulled from the connected Stripe account.</p>
        </div>
        <a
          href={`/api/invoices/export${status ? `?status=${status}` : ""}`}
          className="inline-flex h-8 items-center rounded-md border border-gray-300 bg-white px-3 text-xs font-medium text-gray-800 hover:bg-gray-50"
        >
          Export CSV
        </a>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <Link
            key={f.value || "all"}
            href={f.value ? `/dashboard/invoices?status=${f.value}` : "/dashboard/invoices"}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              status === f.value || (!status && !f.value)
                ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
            }`}
          >
            {f.label}
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader><CardTitle>{rows.length} invoices {status ? `· ${status}` : ""}</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <thead>
              <tr>
                <Th>Customer</Th><Th>Amount</Th><Th>Due date</Th><Th>Days overdue</Th><Th>Status</Th><Th>Stripe</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ inv, cust }) => {
                const over = daysBetween(new Date(), inv.dueDate);
                const isOverdue = inv.status === "open" && over > 0;
                return (
                  <tr key={inv.id}>
                    <Td>
                      <span className="font-medium">{cust.name ?? "—"}</span>
                      <span className="block text-xs text-gray-400">{cust.email}</span>
                    </Td>
                    <Td className="font-medium">{formatUsd(inv.amountDue)}</Td>
                    <Td>{inv.dueDate.toISOString().slice(0, 10)}</Td>
                    <Td>
                      {isOverdue ? (
                        <Badge variant={over > 60 ? "danger" : over > 30 ? "warning" : "default"}>
                          {over}d overdue
                        </Badge>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </Td>
                    <Td>
                      <Badge variant={inv.status === "paid" ? "success" : inv.status === "open" ? "info" : "muted"}>
                        {inv.status}
                      </Badge>
                    </Td>
                    <Td className="text-xs text-gray-400">
                      {inv.hostedUrl ? (
                        <a href={inv.hostedUrl} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">
                          {inv.stripeInvoiceId.slice(-10)}
                        </a>
                      ) : (
                        inv.stripeInvoiceId.slice(-10)
                      )}
                    </Td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr><Td colSpan={6} className="text-gray-400">No invoices match this filter.</Td></tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

