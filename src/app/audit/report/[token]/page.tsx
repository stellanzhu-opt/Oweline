import Link from "next/link";
import { notFound } from "next/navigation";
import { db, getReadyDb } from "@/db";
import { auditReports } from "@/db/schema";
import { eq } from "drizzle-orm";
import { formatUsd } from "@/lib/utils";
import type { HealthSummary } from "@/lib/audit";
import { Card, CardContent, CardHeader, CardTitle, StatCard, Button } from "@/components/ui";
import { LanguageToggle } from "@/components/language-toggle";
import { getLang, createT } from "@/i18n";

export const dynamic = "force-dynamic";

export default async function AuditReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await getReadyDb();
  const [report] = await db.select().from(auditReports).where(eq(auditReports.token, token)).limit(1);
  if (!report) notFound();
  const s = report.summaryJson as unknown as HealthSummary;
  const lang = await getLang();
  const t = createT(lang);

  return (
    <main className="relative mx-auto max-w-3xl px-6 py-16">
      <div className="absolute right-6 top-6"><LanguageToggle current={lang} /></div>
      <Link href="/audit" className="text-sm text-gray-500 hover:text-gray-700">{t("report.newCheck")}</Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">{t("report.title")}</h1>
      <p className="mt-2 text-gray-600">{t("report.intro", { days: s.windowDays })}</p>
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <StatCard label={t("report.overdue")} value={formatUsd(s.overdueTotalCents)} tone="text-red-600" />
        <StatCard label={t("report.outstanding")} value={formatUsd(s.outstandingTotalCents)} />
        <StatCard label={t("report.scanned")} value={String(s.invoiceCount)} />
      </div>
      <Card className="mt-4">
        <CardHeader><CardTitle>{t("report.agingTitle")}</CardTitle></CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase text-gray-500"><th className="py-2">{t("report.bucket")}</th><th className="py-2">{t("report.invoices")}</th><th className="py-2 text-right">{t("report.amount")}</th></tr></thead>
            <tbody>
              {s.aging.map((b) => (
                <tr key={b.label} className="border-t border-gray-100">
                  <td className="py-2.5">{b.label}</td>
                  <td className="py-2.5">{b.count}</td>
                  <td className="py-2.5 text-right font-medium">{formatUsd(b.totalCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <Card className="mt-4">
        <CardHeader><CardTitle>{t("report.failTitle")}</CardTitle></CardHeader>
        <CardContent className="text-sm text-gray-700">
          <p>{t("report.failCount", { count: s.failureCount })}</p>
          <p className="mt-1">
            {t("report.resolved", { count: s.resolvedCount })} — {t("report.stripeAuto", { count: s.stripeAutoCount })}
            {s.resolvedCount > 0 && ` ${t("report.pctResolved", { pct: Math.round(s.stripeAutoRatio * 100) })}`}
            {s.ourFlowCount > 0 && `, ${t("report.ourFlow", { count: s.ourFlowCount })}`}.
          </p>
        </CardContent>
      </Card>
      <div className="mt-8 flex items-center gap-3">
        <Link href="/login"><Button>{t("report.cta")}</Button></Link>
        <span className="text-xs text-gray-400">{t("report.token")}{token.slice(0, 8)}…</span>
      </div>
    </main>
  );
}
