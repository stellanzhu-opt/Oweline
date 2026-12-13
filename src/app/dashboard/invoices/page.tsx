import Link from "next/link";
import { redirect } from "next/navigation";
import { Search } from "lucide-react";
import { getReadyDb, db } from "@/db";
import { invoices, customers } from "@/db/schema";
import { and, eq, inArray, desc, ilike, or, sql } from "drizzle-orm";
import { formatMoney, daysBetween } from "@/lib/utils";
import { getSessionOrg, getOrgConnectionIds } from "@/lib/org";
import { workbenchEnabled } from "@/lib/receivables/rollout";
import { Card, CardContent, CardHeader, CardTitle, Table, Th, Td, Badge, Input } from "@/components/ui";
import { FilterTabs } from "@/components/filter-tabs";
import { InfoHint } from "@/components/ui/info-hint";
import { getLang, createT, type DictKey } from "@/i18n";
import { mayOpenRecoveryLink } from "@/lib/stripe/recovery-links";

export const dynamic = "force-dynamic";

const STATUSES = ["open", "paid", "void", "uncollectible"] as const;
const PAGE_SIZE = 50;

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string; currency?: string; connection?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const status = sp.status && (STATUSES as readonly string[]).includes(sp.status) ? sp.status : undefined;
  const q = sp.q?.trim().slice(0, 100) || undefined;
  const page = Math.max(1, parseInt(sp.page ?? "1", 10) || 1);
  const lang = await getLang();
  const t = createT(lang);
  const so = await getSessionOrg();
  if (!so) redirect("/login");
  const connIds = await getOrgConnectionIds(so.org.id);
  const connection = connIds.find((id) => id === sp.connection);
  const currency = /^[a-z]{3}$/.test(sp.currency ?? "") ? sp.currency : undefined;
  const showWorkbench = workbenchEnabled(so.org.id);
  const zh = lang === "zh";

  const searchCondition = q
    ? or(ilike(customers.name, `%${q}%`), ilike(customers.email, `%${q}%`), ilike(invoices.stripeInvoiceId, `%${q}%`))
    : undefined;

  const filtered = and(inArray(invoices.connectionId, connIds), connection ? eq(invoices.connectionId, connection) : undefined,
    currency ? eq(invoices.currency, currency) : undefined, searchCondition);
  const baseWhere = and(filtered, status ? eq(invoices.status, status) : undefined);

  const [rows, [{ total = 0 } = { total: 0 }], statusCounts, currencies] = await Promise.all([
    db
      .select({ inv: invoices, cust: customers })
      .from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId))
      .where(baseWhere)
      .orderBy(desc(invoices.dueDate))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db.select({ total: sql<number>`cast(count(*) as int)` }).from(invoices).innerJoin(customers, eq(customers.id, invoices.customerId)).where(baseWhere),
    db.select({ status: invoices.status, count: sql<number>`cast(count(*) as int)` }).from(invoices)
      .innerJoin(customers, eq(customers.id, invoices.customerId)).where(filtered).groupBy(invoices.status),
    db.selectDistinct({ currency: invoices.currency }).from(invoices).where(inArray(invoices.connectionId, connIds)).orderBy(invoices.currency),
  ]);

  const countMap = new Map(statusCounts.map((r) => [r.status, r.count]));
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const exportFilters = new URLSearchParams();
  for (const [key, value] of Object.entries({ status, q, currency, connection })) if (value) exportFilters.set(key, value);

  const filterItems = [
    { value: "", label: t("inv.filterAll"), count: statusCounts.reduce((s, r) => s + r.count, 0) },
    ...STATUSES.map((s) => ({ value: s, label: t(`invoiceStatus.${s}` as DictKey), count: countMap.get(s) ?? 0 })),
  ];

  const buildHref = (overrides: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    const merged = { status, q, currency, connection, page: page > 1 ? String(page) : undefined, ...overrides };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return `/dashboard/invoices${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("inv.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("inv.sub")}</p>
        </div>
        <a
          href={`/api/invoices/export${exportFilters.size ? `?${exportFilters}` : ""}`}
          className="inline-flex min-h-11 items-center rounded-md border border-input bg-card px-3 text-sm font-medium text-foreground hover:bg-muted"
        >
          {exportFilters.size ? (zh ? "导出当前筛选 CSV" : "Export filtered CSV") : t("inv.export")}
        </a>
      </div>

      <FilterTabs items={filterItems} activeValue={status ?? ""} basePath={buildHref({ status: undefined, page: undefined })} />

      <form action="/dashboard/invoices" method="get" className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        {status && <input type="hidden" name="status" value={status} />}
        <div className="relative col-span-2 min-w-0">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input name="q" defaultValue={q ?? ""} placeholder={t("inv.searchPlaceholder")} aria-label={t("inv.searchPlaceholder")}
            maxLength={100} className="h-11 pl-9" />
        </div>
        <select name="currency" aria-label={zh ? "币种" : "Currency"} className="min-h-11 min-w-0 rounded-md border bg-card px-2 text-sm" defaultValue={currency ?? ""}>
          <option value="">{zh ? "全部币种" : "All currencies"}</option>
          {currencies.map(({ currency: code }) => <option key={code} value={code}>{code.toUpperCase()}</option>)}
        </select>
        <select name="connection" aria-label={zh ? "Stripe 连接" : "Stripe connection"} className="min-h-11 min-w-0 rounded-md border bg-card px-2 text-sm" defaultValue={connection ?? ""}>
          <option value="">{zh ? "全部连接" : "All connections"}</option>
          {so.conns.map((conn, index) => <option key={conn.id} value={conn.id}>{conn.label ?? `Stripe ${index + 1}`}</option>)}
        </select>
        <button className="col-span-2 min-h-11 rounded-md border bg-card px-3 text-sm font-medium hover:bg-muted">{zh ? "筛选发票" : "Filter invoices"}</button>
      </form>

      <Card>
        <CardHeader>
          <CardTitle>{t("inv.count", { count: total })}{status ? ` · ${t(`invoiceStatus.${status}` as DictKey)}` : ""}</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length > 0 && <ul className="space-y-2 md:hidden">
            {rows.map(({ inv, cust }) => <li key={inv.id} className="rounded-lg border px-3 py-3">
              <div className="flex flex-wrap justify-between gap-2">
                <span className="min-w-0 break-words font-medium">{cust.name ?? cust.email}</span>
                <span className="text-sm tabular-nums">{formatMoney(inv.amountRemaining, inv.currency)}</span>
              </div>
              <p className="mt-1 break-all text-xs text-muted-foreground">{inv.stripeInvoiceId}</p>
              <p className="mt-1 text-sm">{t(`invoiceStatus.${inv.status}` as DictKey)} · {inv.dueDate.toISOString().slice(0, 10)}</p>
              {showWorkbench && <Link className="inline-flex min-h-11 items-center text-sm text-primary underline" href={`/dashboard/receivables?invoice=${inv.id}`}>
                {zh ? "查看账款详情" : "Open case"}
              </Link>}
            </li>)}
          </ul>}
          <div className={rows.length > 0 ? "hidden md:block" : undefined}>
          <Table>
            <thead>
              <tr>
                <Th>{t("inv.thCustomer")}</Th>
                <Th>{t("inv.thAmount")}<InfoHint text={t("inv.hintAmount")} className="ml-1" /></Th>
                <Th>{t("inv.thDue")}<InfoHint text={t("inv.hintDue")} className="ml-1" /></Th>
                <Th>{t("inv.thOverdue")}<InfoHint text={t("inv.hintOverdue")} className="ml-1" /></Th>
                <Th>{t("inv.thStatus")}<InfoHint text={t("inv.hintStatus")} className="ml-1" /></Th>
                <Th>{t("inv.thStripe")}</Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ inv, cust }) => {
                const over = daysBetween(new Date(), inv.dueDate);
                const isOverdue = inv.status === "open" && over > 0;
                return (
                  <tr key={inv.id}>
                    <Td>
                      {showWorkbench ? <Link className="font-medium underline underline-offset-2" href={`/dashboard/receivables?invoice=${inv.id}`}>{cust.name ?? inv.stripeInvoiceId}</Link>
                        : <span className="font-medium">{cust.name ?? "—"}</span>}
                      <span className="block text-xs text-muted-foreground">
                        {inv.stripePaymentContext?.recipientMissing === true ? t("inv.emailMissing") : cust.email || t("inv.emailMissing")}
                      </span>
                    </Td>
                    <Td className="font-medium">{formatMoney(inv.amountRemaining, inv.currency)}</Td>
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
                      {mayOpenRecoveryLink(inv) ? (
                        <a href={`/dashboard/invoices/${inv.id}/recovery`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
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
                <tr><Td colSpan={6} className="py-8 text-center text-muted-foreground">
                  <p>{t("inv.empty")}</p>
                  <Link href="/dashboard/settings/connections" className="mt-2 inline-block text-xs font-medium text-primary hover:underline">{t("inv.emptyCta")}</Link>
                </Td></tr>
              )}
            </tbody>
          </Table>
          </div>

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-3">
              <span className="text-xs text-muted-foreground">{t("inv.pageInfo", { page, total: totalPages })}</span>
              <div className="flex gap-2">
                {page > 1 && <Link href={buildHref({ page: String(page - 1) })} className="inline-flex h-7 items-center rounded-md border border-input px-2.5 text-xs font-medium text-foreground hover:bg-muted">{lang === "zh" ? "← 上一页" : "← Prev"}</Link>}
                {page < totalPages && <Link href={buildHref({ page: String(page + 1) })} className="inline-flex h-7 items-center rounded-md border border-input px-2.5 text-xs font-medium text-foreground hover:bg-muted">{lang === "zh" ? "下一页 →" : "Next →"}</Link>}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
