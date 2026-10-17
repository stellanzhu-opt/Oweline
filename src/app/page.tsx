import Link from "next/link";
import { Button, Card, Badge } from "@/components/ui";

const FEATURES = [
  ["Failure triage", "Every failed payment and overdue invoice is classified (soft decline / expired card / hard decline / invoice unpaid) so follow-up actually fits the situation."],
  ["Configurable escalation", "Set timing, tone and recipients per category. B2B-safe: human approval before anything sensitive goes out."],
  ["Cash-flow view", "Outstanding totals, aging buckets (0–30 / 31–60 / 61+), and recovered money split between Stripe automation and your follow-up."],
];

export default function Home() {
  return (
    <main className="mx-auto max-w-5xl px-6 py-16">
      <div className="flex items-center justify-between">
        <span className="text-lg font-bold tracking-tight">ChargeRecover</span>
        <Link href="/login"><Button variant="outline" size="sm">Sign in</Button></Link>
      </div>
      <section className="mt-20 text-center">
        <Badge variant="info">Built for Stripe-powered B2B businesses</Badge>
        <h1 className="mx-auto mt-4 max-w-2xl text-4xl font-bold tracking-tight text-gray-900 sm:text-5xl">
          Get overdue invoices and failed payments <span className="text-indigo-600">paid faster</span>.
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-lg text-gray-600">
          Not another dunning robot. ChargeRecover tells you what to chase this week, drafts the reminder,
          and keeps every send under your control.
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Link href="/audit"><Button size="lg">Run a free health check</Button></Link>
          <Link href="/login"><Button size="lg" variant="outline">Open dashboard</Button></Link>
        </div>
      </section>
      <section className="mt-16 grid gap-4 sm:grid-cols-3">
        {FEATURES.map(([title, desc]) => (
          <Card key={title} className="p-5">
            <h3 className="font-semibold">{title}</h3>
            <p className="mt-2 text-sm text-gray-600">{desc}</p>
          </Card>
        ))}
      </section>
      <footer className="mt-20 border-t border-gray-200 pt-6 text-center text-xs text-gray-400">
        ChargeRecover — local review build · Stripe mode: demo data
      </footer>
    </main>
  );
}
