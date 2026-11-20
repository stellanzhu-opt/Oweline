import { getReadyDb, db } from "@/db";
import { invoices, customers, orgs, stripeConnections } from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { daysBetween, formatMoney } from "@/lib/utils";
import { confirmBackfillAction } from "@/app/actions";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Button, Badge, Table, Th, Td } from "@/components/ui";
import { getLang, createT } from "@/i18n";
import { getCurrentUser } from "@/lib/security/authz";
import { isUsableActiveConnection, primaryConnection } from "@/lib/stripe/account";

export const dynamic = "force-dynamic";

export default async function BackfillPage({ searchParams }: { searchParams: Promise<{ imported?: string; confirmed?: string; connectionId?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);

  const current = await getCurrentUser();
  const [org] = current
    ? await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.ownerUserId, current.user.id)).limit(1)
    : [];
  const connections = org
    ? await db
        .select({
          id: stripeConnections.id,
          status: stripeConnections.status,
          stripeAccountId: stripeConnections.stripeAccountId,
          createdAt: stripeConnections.createdAt,
        })
        .from(stripeConnections)
        .where(eq(stripeConnections.orgId, org.id))
    : [];
  const selected = sp.connectionId ? connections.find((item) => item.id === sp.connectionId) : primaryConnection(connections);
  const conn = selected && isUsableActiveConnection(selected) ? selected : null;
  const rows = conn
    ? await db
        .select({ inv: invoices, cust: customers })
        .from(invoices)
        .innerJoin(customers, eq(customers.id, invoices.customerId))
        .where(and(eq(invoices.connectionId, conn.id), eq(invoices.backfillStatus, "imported"), eq(invoices.status, "open")))
        .limit(50)
    : [];
  const [total] = conn ? await db.select({ count: sql<number>`count(*)::int` }).from(invoices).where(and(eq(invoices.connectionId, conn.id), eq(invoices.backfillStatus, "imported"), eq(invoices.status, "open"))) : [];

  const bucketOf = (over: number) => (over <= 30 ? "0_30" : over <= 60 ? "31_60" : "61p");
  const counts = { "0_30": 0, "31_60": 0, "61p": 0 } as Record<string, number>;
  for (const { inv } of rows) counts[bucketOf(Math.max(0, daysBetween(new Date(), inv.dueDate)))]++;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("bf.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("bf.sub")}</p>
      </div>

      <form method="get" className="flex gap-2">
        <select name="connectionId" defaultValue={conn?.id} className="rounded border border-border bg-background p-2" aria-label={lang === "zh" ? "Stripe 连接" : "Stripe connection"}>
          {connections.filter(isUsableActiveConnection).map((item) => <option key={item.id} value={item.id}>{item.stripeAccountId}</option>)}
        </select>
        <Button type="submit" variant="outline">{lang === "zh" ? "查看" : "View"}</Button>
      </form>

      {sp.imported && (
        <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 text-sm text-primary">{t("bf.imported", { count: sp.imported })}</div>
      )}
      {sp.confirmed && (
        <div className="rounded-lg border border-success/25 bg-success/10 p-4 text-sm text-success">{t("bf.confirmed", { count: sp.confirmed })}</div>
      )}

      {rows.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">{t("bf.empty")}</CardContent></Card>
      ) : (
        <form action={confirmBackfillAction} className="space-y-4">
          <input type="hidden" name="connectionId" value={conn!.id} />
          {rows.map(({ inv }) => <input key={inv.id} type="hidden" name="invoiceId" value={inv.id} />)}
          <Card>
            <CardHeader>
              <CardTitle>{t("bf.imported", { count: rows.length })}</CardTitle>
              <CardDescription>{t("bf.sub")} {lang === "zh" ? `本页 ${rows.length} 张，共 ${total?.count ?? 0} 张；本次只确认本页选定账龄的发票。` : `Showing ${rows.length} of ${total?.count ?? 0}; confirmation applies only to the displayed invoices in selected age buckets.`}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap gap-3">
                {(["0_30", "31_60", "61p"] as const).map((b) => (
                  <label key={b} className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
                    <input type="checkbox" name="bucket" value={b} className="h-4 w-4 rounded border-input" />
                    {t(b === "0_30" ? "bf.bucket0" : b === "31_60" ? "bf.bucket60" : "bf.bucket61")}
                    <span className="text-xs text-muted-foreground">({counts[b]})</span>
                  </label>
                ))}
              </div>
              <Table>
                <thead>
                  <tr><Th>{t("inv.thCustomer")}</Th><Th>{t("inv.thAmount")}</Th><Th>{t("inv.thOverdue")}</Th><Th>{t("bf.statusBadge")}</Th></tr>
                </thead>
                <tbody>
                  {rows.map(({ inv, cust }) => {
                    const over = Math.max(0, daysBetween(new Date(), inv.dueDate));
                    return (
                      <tr key={inv.id}>
                        <Td><span className="font-medium">{cust.name ?? "—"}</span><span className="block text-xs text-muted-foreground">{cust.email}</span></Td>
                        <Td className="font-medium">{formatMoney(inv.amountRemaining, inv.currency)}</Td>
                        <Td>{t("ap.day", { days: over })}</Td>
                        <Td><Badge variant="warning">{t("bf.pausedBadge")}</Badge></Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
              <Button type="submit">{t("bf.confirmBtn")}</Button>
            </CardContent>
          </Card>
        </form>
      )}
    </div>
  );
}
