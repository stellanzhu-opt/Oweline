import Link from "next/link";
import { redirect } from "next/navigation";
import { getReadyDb, db } from "@/db";
import { invoices, customers } from "@/db/schema";
import { and, eq, inArray, desc } from "drizzle-orm";
import { formatUsd, daysBetween } from "@/lib/utils";
import { getSessionOrg, getOrgConnectionIds } from "@/lib/org";
import { Card, CardContent, CardHeader, CardTitle, Table, Th, Td, Badge } from "@/components/ui";
import { getLang, createT, type DictKey } from "@/i18n";

export const dynamic = "force-dynamic";

const STATUSES = ["open", "paid", "void", "uncollectible"] as const;

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const status = sp.status && (STATUSES as readonly string[]).includes(sp.status) ? sp.status : undefined;
  const lang = await getLang();
  const t = createT(lang);
  const so = await getSessionOrg();
  if (!so) redirect("/login");
  const connIds = await getOrgConnectionIds(so.org.id);

  const rows = await db
    .select({ inv: invoices, cust: customers })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(inArray(invoices.connectionId, connIds), status ? eq(invoices.status, status) : undefined))
    .orderBy(desc(invoices.dueDate))
    .limit(100);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("inv.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("inv.sub")}</p>
        </div>
        <a
          href={`/api/invoices/export${status ? `?status=${status}` : ""}`}
          className="inline-flex h-8 items-center rounded-md border border-input bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"
        >
          {t("inv.export")}
        </a>
      </div>

      <div className="flex flex-wrap gap-2">
        {[{ value: "", key: "inv.filterAll" as DictKey }, ...STATUSES.map((s) => ({ value: s, key: `invoiceStatus.${s}` as DictKey }))].map((f) => (
          <Link
            key={f.value || "all"}
            href={f.value ? `/dashboard/invoices?status=${f.value}` : "/dashboard/invoices"}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              status === f.value || (!status && !f.value)
                ? "border-indigo-200 bg-indigo-50 text-indigo-700"
                : "border-border bg-card text-muted-foreground hover:bg-muted"
            }`}
          >
            {t(f.key)}
          </Link>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            {t("inv.count", { count: rows.length })}{status ? ` · ${t(`invoiceStatus.${status}` as DictKey)}` : ""}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <thead>
              <tr>
                <Th>{t("inv.thCustomer")}</Th><Th>{t("inv.thAmount")}</Th><Th>{t("inv.thDue")}</Th>
                <Th>{t("inv.thOverdue")}</Th><Th>{t("inv.thStatus")}</Th><Th>{t("inv.thStripe")}</Th>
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
                      <span className="block text-xs text-muted-foreground">{cust.email}</span>
                    </Td>
                    <Td className="font-medium">{formatUsd(inv.amountDue)}</Td>
                    <Td>{inv.dueDate.toISOString().slice(0, 10)}</Td>
                    <Td>
                      {isOverdue ? (
                        <Badge variant={over > 60 ? "danger" : over > 30 ? "warning" : "default"}>
                          {t("inv.overdue", { days: over })}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </Td>
                    <Td>
                      <Badge variant={inv.status === "paid" ? "success" : inv.status === "open" ? "info" : "muted"}>
                        {t(`invoiceStatus.${inv.status}` as DictKey)}
                      </Badge>
                    </Td>
                    <Td className="text-xs text-muted-foreground">
                      {inv.hostedUrl ? (
                        <a href={inv.hostedUrl} target="_blank" rel="noreferrer" className="text-primary hover:underline">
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
                <tr><Td colSpan={6} className="text-muted-foreground">{t("inv.empty")}</Td></tr>
              )}
            </tbody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

