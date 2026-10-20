import { auth } from "@/auth";
import { getReadyDb, db } from "@/db";
import { plansBilling } from "@/db/schema";
import { eq } from "drizzle-orm";
import { subscribeAction } from "@/app/actions";
import { getStripeMode } from "@/lib/stripe/provider";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Button, Badge } from "@/components/ui";
import { getLang, createT } from "@/i18n";

export const dynamic = "force-dynamic";

const PLANS = [
  {
    id: "starter", name: "Starter", price: "$49/mo", blurbKey: "bl.starterBlurb" as const,
    features: ["bl.f1a", "bl.f1b", "bl.f1c", "bl.f2c", "bl.f2d"] as const,
  },
  {
    id: "growth", name: "Growth", price: "$119/mo", blurbKey: "bl.growthBlurb" as const, recommended: true,
    features: ["bl.f2a", "bl.f2b"] as const,
  },
  {
    id: "scale", name: "Scale", price: "$249/mo", blurbKey: "bl.scaleBlurb" as const,
    features: ["bl.f3a", "bl.f3b", "bl.f3c"] as const,
  },
];

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ success?: string; canceled?: string; error?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  const session = await auth();
  const userId = session!.user!.id!;
  const [current] = await db.select().from(plansBilling).where(eq(plansBilling.userId, userId)).limit(1);
  const mode = getStripeMode();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("bl.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("bl.sub")}</p>
      <p className="text-xs text-muted-foreground">{t("bl.annualNote")}</p>
      </div>

      {sp.success === "1" && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">
          {t("bl.success")}
        </div>
      )}
      {sp.canceled === "1" && (
        <div className="rounded-lg border border-border bg-muted p-4 text-sm text-muted-foreground">{t("bl.canceled")}</div>
      )}
      {sp.error === "missing_price_env" && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-700">
          {t("bl.errorPrice")}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("bl.currentTitle")}</CardTitle>
          <CardDescription>
            {current?.plan && current.plan !== "free"
              ? t("bl.currentOn", { plan: current.plan, date: current.currentPeriodEnd ? new Date(current.currentPeriodEnd).toLocaleDateString() : "—" })
              : t("bl.currentNone")}
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        {PLANS.map((p) => {
          const isCurrent = current?.plan === p.id && current?.status === "active";
          const highlight = isCurrent || (!current && (p as { recommended?: boolean }).recommended);
          return (
            <Card key={p.id} className={highlight ? "border-primary/40 shadow-md ring-2 ring-primary/15" : ""}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>{p.name}</CardTitle>
                  {isCurrent ? <Badge>{t("bl.current")}</Badge>
                    : (p as { recommended?: boolean }).recommended ? <Badge variant="info">{t("bl.recommended")}</Badge>
                    : null}
                </div>
                <p className="text-2xl font-bold">{p.price}</p>
                <CardDescription>{t(p.blurbKey)}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <ul className="space-y-1.5 text-sm text-muted-foreground">
                  {p.features.map((f) => (
                    <li key={f} className="flex gap-2"><span className="text-primary">✓</span>{t(f)}</li>
                  ))}
                </ul>
                <form action={subscribeAction}>
                  <input type="hidden" name="plan" value={p.id} />
                  <Button type="submit" className="w-full" variant={isCurrent ? "outline" : "default"} disabled={isCurrent}>
                    {isCurrent ? t("bl.active") : mode === "live" ? t("bl.subscribeLive") : t("bl.subscribeMock")}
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






