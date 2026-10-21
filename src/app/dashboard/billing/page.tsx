import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getReadyDb, db } from "@/db";
import { plansBilling } from "@/db/schema";
import { eq } from "drizzle-orm";
import { subscribeAction } from "@/app/actions";
import { getStripeMode } from "@/lib/stripe/provider";
import { trialDaysLeft } from "@/lib/plans/plan";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Button, Badge } from "@/components/ui";
import { getLang, createT, type DictKey } from "@/i18n";

export const dynamic = "force-dynamic";

/** Single source of truth: rendered from the gating config so copy can never drift from code. */
const TIER_CARDS: {
  id: "starter" | "growth" | "scale";
  price: string;
  capUsd: string;
  blurbKey: DictKey;
  features: { key: DictKey; coming?: boolean }[];
  recommended?: boolean;
}[] = [
  {
    id: "starter", price: "$49/mo", capUsd: "$40k", blurbKey: "bl.starterBlurb",
    features: [
      { key: "bl.f1a" }, { key: "bl.f1b" }, { key: "bl.f1c" },
      { key: "bl.f2c" }, { key: "bl.f2d" }, { key: "bl.fRules4" },
      { key: "bl.fBasicContact" }, { key: "bl.fDelegation" }, { key: "bl.fNotifications" },
    ],
  },
  {
    id: "growth", price: "$119/mo", capUsd: "$200k", blurbKey: "bl.growthBlurb", recommended: true,
    features: [
      { key: "bl.f3a" }, { key: "bl.fRulesUnlimited" }, { key: "bl.fAdvRouting" },
      { key: "bl.fDomain", coming: true }, { key: "bl.fSlack", coming: true }, { key: "bl.fAi", coming: true },
    ],
  },
  {
    id: "scale", price: "$249/mo", capUsd: "$1M", blurbKey: "bl.scaleBlurb",
    features: [
      { key: "bl.f3a" }, { key: "bl.fApi", coming: true }, { key: "bl.fOnboard" },
    ],
  },
];

export default async function BillingPage({ searchParams }: { searchParams: Promise<{ success?: string; canceled?: string; error?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  const session = await auth();
  if (!session?.user) redirect("/login");
  const userId = session.user.id!;
  const [current] = await db.select().from(plansBilling).where(eq(plansBilling.userId, userId)).limit(1);
  const mode = getStripeMode();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("bl.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("bl.sub")}</p>
        <p className="text-xs text-muted-foreground">{t("bl.annualNote")}</p>
      </div>

      {sp.error === "readonly" && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-700">{t("bl.errorReadonly")}</div>
      )}
      {sp.success === "1" && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">{t("bl.success")}</div>
      )}
      {sp.canceled === "1" && (
        <div className="rounded-lg border border-border bg-muted p-4 text-sm text-muted-foreground">{t("bl.canceled")}</div>
      )}
      {sp.error === "missing_price_env" && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-700">{t("bl.errorPrice")}</div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("bl.currentTitle")}</CardTitle>
          <CardDescription>
            {current?.plan && !["free", "trial", "read_only"].includes(current.plan)
              ? t("bl.currentOn", { plan: current.plan, date: current.currentPeriodEnd ? new Date(current.currentPeriodEnd).toLocaleDateString() : "—" })
              : current?.plan === "trial"
                ? t("dash.trialBanner", { days: trialDaysLeft(current.trialEndsAt) ?? 0 })
                : t("bl.currentNone")}
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        {TIER_CARDS.map((p) => {
          const isCurrent = current?.plan === p.id && current?.status === "active";
          const highlight = isCurrent || (!current && p.recommended);
          return (
            <Card key={p.id} className={highlight ? "border-primary/40 shadow-md ring-2 ring-primary/15" : ""}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>{p.id.charAt(0).toUpperCase() + p.id.slice(1)}</CardTitle>
                  {isCurrent ? <Badge>{t("bl.current")}</Badge>
                    : p.recommended ? <Badge variant="info">{t("bl.recommended")}</Badge>
                    : null}
                </div>
                <p className="text-2xl font-bold">{p.price}</p>
                <p className="text-xs font-semibold text-primary">{t("bl.capLabel")} {p.capUsd}</p>
                <CardDescription>{t(p.blurbKey)}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <ul className="space-y-1.5 text-sm text-muted-foreground">
                  {p.features.map((f) => (
                    <li key={f.key} className="flex gap-2">
                      <span className="text-primary">✓</span>
                      <span>{t(f.key)}{f.coming && <span className="ml-1.5 rounded-full border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium">{t("bl.comingSoon")}</span>}</span>
                    </li>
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