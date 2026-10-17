import Link from "next/link";
import { runAuditAction } from "@/app/actions";
import { getReadyDb } from "@/db";
import { getDemoOrg } from "@/lib/audit";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  await getReadyDb();
  const org = await getDemoOrg();
  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <Link href="/" className="text-sm text-gray-500 hover:text-gray-700">← Back</Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">Free receivables health check</h1>
      <p className="mt-3 text-gray-600">
        Connect a Stripe account (read-only) and we&apos;ll show you: how much is currently overdue, how it&apos;s aging,
        and how many failed payments Stripe already recovered on its own. No signup, no credit card, no data retained
        beyond the summary.
      </p>
      <Card className="mt-8">
        <CardHeader>
          <CardTitle>Run the check</CardTitle>
          <CardDescription>
            {org
              ? "Demo mode: this reads the built-in demo dataset (90-day window)."
              : "Demo mode: dataset is initializing, refresh once."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={runAuditAction}>
            <Button type="submit" size="lg" disabled={!org}>Run health check with demo data</Button>
          </form>
          <ul className="mt-5 space-y-1.5 text-sm text-gray-600">
            <li>• Overdue totals & aging distribution (0–30 / 31–60 / 61+ days)</li>
            <li>• Failed payment events and how many Stripe auto-recovered</li>
            <li>• A shareable report link generated with a random token</li>
          </ul>
        </CardContent>
      </Card>
    </main>
  );
}

