import { auth } from "@/auth";
import { getReadyDb, db } from "@/db";
import { plansBilling } from "@/db/schema";
import { eq } from "drizzle-orm";
import { subscribeAction } from "@/app/actions";
import { getStripeMode } from "@/lib/stripe/provider";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Button, Badge } from "@/components/ui";

export const dynamic = "force-dynamic";

const PLANS = [
  { id: "starter", name: "Starter", price: "$29/mo", blurb: "Up to $10k recovered volume / month.", features: ["Stripe Connect sync", "Smart dunning engine", "Recovery attribution"] },
  { id: "growth", name: "Growth", price: "$79/mo", blurb: "For teams actively chasing receivables.", features: ["Everything in Starter", "Custom rule workflows", "Approval queues", "CSV export"] },
  { id: "scale", name: "Scale", price: "$199/mo", blurb: "High volume with dedicated support.", features: ["Everything in Growth", "Priority support", "Audit report branding", "Multi-org (soon)"] },
];

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ success?: string; canceled?: string; error?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const session = await auth();
  const userId = session!.user!.id!;
  const [current] = await db.select().from(plansBilling).where(eq(plansBilling.userId, userId)).limit(1);
  const mode = getStripeMode();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Billing</h1>
        <p className="text-sm text-gray-500">ChargeRecover subscription — success-based pricing means you keep the upside.</p>
      </div>

      {sp.success === "1" && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">
          Subscription activated — welcome aboard.
        </div>
      )}
      {sp.canceled === "1" && (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm text-gray-600">Checkout canceled.</div>
      )}
      {sp.error === "missing_price_env" && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-700">
          Live mode requires STRIPE_PRICE_* environment variables for each plan.
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Current plan</CardTitle>
          <CardDescription>
            {current?.plan && current.plan !== "free"
              ? `You are on ${current.plan} · renews ${current.currentPeriodEnd ? new Date(current.currentPeriodEnd).toLocaleDateString() : "—"}`
              : "No paid plan yet. Pick one below to activate."}
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        {PLANS.map((p) => {
          const isCurrent = current?.plan === p.id && current?.status === "active";
          return (
            <Card key={p.id} className={isCurrent ? "border-indigo-300 ring-2 ring-indigo-100" : ""}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>{p.name}</CardTitle>
                  {isCurrent && <Badge>current</Badge>}
                </div>
                <p className="text-2xl font-bold">{p.price}</p>
                <CardDescription>{p.blurb}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <ul className="space-y-1.5 text-sm text-gray-600">
                  {p.features.map((f) => (
                    <li key={f} className="flex gap-2"><span className="text-indigo-500">✓</span>{f}</li>
                  ))}
                </ul>
                <form action={subscribeAction}>
                  <input type="hidden" name="plan" value={p.id} />
                  <Button type="submit" className="w-full" variant={isCurrent ? "outline" : "default"} disabled={isCurrent}>
                    {isCurrent ? "Active" : mode === "live" ? "Subscribe via Stripe" : "Simulate subscribe"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
