import Link from "next/link";
import { notFound } from "next/navigation";
import { db, getReadyDb } from "@/db";
import { auditReports } from "@/db/schema";
import { eq } from "drizzle-orm";
import { formatUsd } from "@/lib/utils";
import type { HealthSummary } from "@/lib/audit";
import { Card, CardContent, CardHeader, CardTitle, StatCard, Button } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AuditReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  await getReadyDb();
  const [report] = await db.select().from(auditReports).where(eq(auditReports.token, token)).limit(1);
  if (!report) notFound();
  const s = report.summaryJson as unknown as HealthSummary;

  return (
    <main className="mx-auto max-w-3xl px-6 py-16">
      <Link href="/audit" className="text-sm text-gray-500 hover:text-gray-700">← New check</Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">Receivables health check</h1>
      <p className="mt-2 text-gray-600">
        Facts from the last {s.windowDays} days. No estimates, no projections — just what the data shows today.
      </p>
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <StatCard label="Currently overdue" value={formatUsd(s.overdueTotalCents)} tone="text-red-600" />
        <StatCard label="Total outstanding" value={formatUsd(s.outstandingTotalCents)} />
        <StatCard label="Invoices scanned" value={String(s.invoiceCount)} />
      </div>
      <Card className="mt-4">
        <CardHeader><CardTitle>How the overdue money is aging</CardTitle></CardHeader>
        <CardContent>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase text-gray-500"><th className="py-2">Bucket</th><th className="py-2">Invoices</th><th className="py-2 text-right">Amount</th></tr></thead>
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
        <CardHeader><CardTitle>Failed payments</CardTitle></CardHeader>
        <CardContent className="text-sm text-gray-700">
          <p>{s.failureCount} failed payment events in the window.</p>
          <p className="mt-1">{s.resolvedCount} have been resolved —
            {" "}{s.stripeAutoCount} by Stripe&apos;s own retry engine
            {s.resolvedCount > 0 && ` (${Math.round(s.stripeAutoRatio * 100)}% of resolved)`}
            {s.ourFlowCount > 0 && `, ${s.ourFlowCount} recovered through follow-up emails`}.
          </p>
        </CardContent>
      </Card>
      <div className="mt-8 flex items-center gap-3">
        <Link href="/login"><Button>See it on your own data — sign in</Button></Link>
        <span className="text-xs text-gray-400">Report token: {token.slice(0, 8)}…</span>
      </div>
    </main>
  );
}

