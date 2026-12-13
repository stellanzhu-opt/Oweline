import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { getReadyDb } from "@/db";
import { formatMoney, formatUsd } from "@/lib/utils";
import { DEMO_HEALTH_SUMMARY, getAuditReport } from "@/lib/audit";
import { SiteNav } from "@/components/site-nav";
import { SiteFooter } from "@/components/site-footer";
import { ThemeToggle } from "@/components/theme-toggle";
import { Card, CardContent, CardHeader, CardTitle, StatCard, Button, Badge } from "@/components/ui";
import { getLang, createT } from "@/i18n";
import { RecoverySummaryPanel } from "@/components/recovery-summary";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";
export const metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};

const DOT_COLORS = ["bg-chart-1", "bg-chart-2", "bg-chart-3"];

export default async function AuditReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const demo = token === "demo";
  if (!demo) await getReadyDb();
  const report = demo ? { summary: DEMO_HEALTH_SUMMARY, expiresAt: null } : await getAuditReport(token);
  if (!report) notFound();
  const s = report.summary;
  const lang = await getLang();
  const t = createT(lang);

  return (
    <div className="min-h-screen bg-background">
      <SiteNav lang={lang} />
      <main id="main-content" className="pb-20 pt-32 md:pt-40">
        <div className="mx-auto max-w-5xl px-5 md:px-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div><Badge variant="softPrimary">{lang === "zh" ? "应收健康报告" : "Receivables health report"}</Badge><h1 className="mt-4 text-balance text-4xl font-bold tracking-[-0.035em] md:text-5xl">{t("report.title")}</h1><p className="mt-4 max-w-2xl text-base leading-7 text-muted-foreground md:text-lg">{t("report.intro", { days: s.windowDays })}</p></div>
            <ThemeToggle label={lang === "zh" ? "切换明暗主题" : "Toggle light and dark theme"} />
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            {report.expiresAt ? t("report.expires", { date: report.expiresAt.toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US") }) : lang === "zh" ? "演示报告 · 示例数据" : "Demo report · sample data"}
          </p>
          {s.paymentEvidence && <div className="mt-6"><RecoverySummaryPanel summary={s.paymentEvidence} zh={lang === "zh"} /></div>}
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard label={t("report.overdue")} value={s.balanceByCurrency?.map((row) => formatMoney(row.overdue, row.currency)).join(" / ") || formatUsd(s.overdueTotalCents)} tone="text-destructive" />
            <StatCard label={t("report.outstanding")} value={s.balanceByCurrency?.map((row) => formatMoney(row.outstanding, row.currency)).join(" / ") || formatUsd(s.outstandingTotalCents)} />
            <StatCard label={t("report.scanned")} value={String(s.invoiceCount)} />
            {s.paymentEvidence?.basis !== "ledger" && <StatCard label={lang === "zh" ? "未观察到跟进的占比（历史推断）" : "No follow-up observed (Legacy)"} value={`${Math.round(s.stripeAutoRatio * 100)}%`} sub={lang === "zh" ? "已解决失败记录" : "of resolved failures"} />}
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_.8fr]">
            <Card>
              <CardHeader><CardTitle>{t("report.agingTitle")}{s.balanceByCurrency ? " · USD" : ""}</CardTitle></CardHeader>
              <CardContent>
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="py-2">{t("report.bucket")}</th><th className="py-2">{t("report.invoices")}</th><th className="py-2 text-right">{t("report.amount")}</th></tr></thead>
                  <tbody>{s.aging.map((b, i) => (
                    <tr key={b.label} className="border-t border-border/60"><td className="py-2.5"><span className="inline-flex items-center gap-2"><span className={`size-2 rounded-full ${DOT_COLORS[i % DOT_COLORS.length]}`} />{b.label}</span></td><td className="py-2.5 tabular-nums">{b.count}</td><td className="py-2.5 text-right font-medium tabular-nums">{formatUsd(b.totalCents)}</td></tr>
                  ))}</tbody>
                </table>
              </CardContent>
            </Card>
            <Card className="flex flex-col">
              <CardHeader><CardTitle>{t("report.failTitle")}</CardTitle></CardHeader>
              <CardContent className="flex-1">
                <p className="text-sm">{t("report.failCount", { count: s.failureCount })}</p>
                <div className="mt-4 space-y-2 text-sm text-muted-foreground">
                  <p>{t("report.resolved", { count: s.resolvedCount })}</p>
                  {s.paymentEvidence?.basis !== "ledger" && <>
                    <p className="font-medium">{lang === "zh" ? "历史推断 · 已解决失败记录" : "Legacy heuristic · Resolved failure records"}</p>
                    <p>{lang === "zh" ? `${s.stripeAutoCount} 条在付款前 14 天内未观察到 Oweline 跟进` : `${s.stripeAutoCount} with no Oweline follow-up observed in the 14 days before payment`}</p>
                    <p>{lang === "zh" ? `${s.ourFlowCount} 条在付款前 14 天内观察到 Oweline 跟进` : `${s.ourFlowCount} with an Oweline follow-up observed in the 14 days before payment`}</p>
                  </>}
                </div>
              </CardContent>
              <CardContent className="rounded-b-2xl rounded-t-none border-t border-border bg-primary/5">
                <Link href="/login"><Button className="w-full">{t("report.cta")}<ArrowRight /></Button></Link>
                <p className="mt-3 truncate text-center text-[10px] text-muted-foreground">{t("report.token")}{token.slice(0, 8)}…</p>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>
      <SiteFooter lang={lang} />
    </div>
  );
}
