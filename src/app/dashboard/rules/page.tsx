import { redirect } from "next/navigation";
import { getReadyDb, db } from "@/db";
import { dunningRules, dunningEvents, invoices, paymentFailures } from "@/db/schema";
import { eq, asc, and, inArray } from "drizzle-orm";
import { getSessionOrg } from "@/lib/org";
import { FileWarning, RefreshCw, CalendarX, Ban } from "lucide-react";
import { saveRulesAction, toggleAutoApproveAction } from "@/app/actions";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Button, Select, Input, Label, Badge } from "@/components/ui";
import { getLang, createT, type DictKey } from "@/i18n";

export const dynamic = "force-dynamic";

const CATEGORY_KEY: Record<string, DictKey> = {
  invoice_unpaid: "rl.cat_invoice_unpaid",
  soft: "rl.cat_soft",
  expired: "rl.cat_expired",
  hard: "rl.cat_hard",
};

const CATEGORY_ICON: Record<string, React.ReactNode> = {
  invoice_unpaid: <FileWarning />,
  soft: <RefreshCw />,
  expired: <CalendarX />,
  hard: <Ban />,
};

export default async function RulesPage() {
  await getReadyDb();
  const lang = await getLang();
  const t = createT(lang);
  const so = await getSessionOrg();
  if (!so) redirect("/login");
  const rules = await db.select().from(dunningRules).where(eq(dunningRules.orgId, so.org.id)).orderBy(asc(dunningRules.category), asc(dunningRules.offsetDays));

  const byCategory = new Map<string, typeof rules>();
  for (const r of rules) {
    const list = byCategory.get(r.category) ?? [];
    list.push(r);
    byCategory.set(r.category, list);
  }

  // Gradual delegation stats (evidence: report 2.2 — approval is a trust-building
  // mechanism; show per-category pay-after-send rate and let users hand over control).
  const orgRuleIds = rules.map((r) => r.id);
  const sentRows = orgRuleIds.length
    ? await db
        .select({ ruleId: dunningEvents.ruleId, category: dunningRules.category, status: dunningEvents.status })
        .from(dunningEvents)
        .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
        .where(and(inArray(dunningEvents.ruleId, orgRuleIds), eq(dunningEvents.status, "sent")))
    : [];
  const sentByCategory = new Map<string, number>();
  for (const s of sentRows) sentByCategory.set(s.category, (sentByCategory.get(s.category) ?? 0) + 1);
  const paidRows = orgRuleIds.length
    ? await db
        .select({ category: dunningRules.category, resolution: paymentFailures.resolution })
        .from(dunningEvents)
        .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
        .innerJoin(invoices, eq(invoices.id, dunningEvents.invoiceId))
        .innerJoin(paymentFailures, eq(paymentFailures.invoiceId, invoices.id))
        .where(and(inArray(dunningEvents.ruleId, orgRuleIds), eq(dunningEvents.status, "sent")))
    : [];
  const paidByCategory = new Map<string, number>();
  for (const p of paidRows) {
    if (p.resolution === "our_flow") paidByCategory.set(p.category, (paidByCategory.get(p.category) ?? 0) + 1);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("rl.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("rl.sub")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("rl.delegTitle")}</CardTitle>
          <CardDescription>{t("rl.delegDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {(["invoice_unpaid", "soft", "expired", "hard"] as const).map((cat) => {
            const sent = sentByCategory.get(cat) ?? 0;
            const paid = paidByCategory.get(cat) ?? 0;
            const anyApproval = rules.some((r) => r.category === cat && r.requireApproval);
            return (
              <div key={cat} className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-medium capitalize">{cat.replace("_", " ")}</p>
                  <p className="text-xs text-muted-foreground">{sent} sent · {paid} paid after our email</p>
                </div>
                {anyApproval ? (
                  <form action={toggleAutoApproveAction}>
                    <input type="hidden" name="category" value={cat} />
                    <input type="hidden" name="enable" value="1" />
                    <Button type="submit" variant="outline" size="sm">{t("rl.autoBtn")}</Button>
                  </form>
                ) : (
                  <Badge variant="success">{t("rl.autoBadge")}</Badge>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <form action={saveRulesAction} className="space-y-6">
        {[...byCategory.entries()].map(([category, list]) => (
          <Card key={category}>
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-lg bg-secondary text-secondary-foreground [&_svg]:size-4">{CATEGORY_ICON[category]}</span>
                <div>
                  <CardTitle>{t(CATEGORY_KEY[category])}</CardTitle>
                  <p className="text-xs text-muted-foreground">{t("rl.fires", { count: list.length })}</p>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {list.map((r) => (
                <div key={r.id} className="grid items-end gap-3 rounded-lg border border-border/60 bg-muted/50 p-4 sm:grid-cols-2 lg:grid-cols-5">
                  <div>
                    <Label>{t("rl.trigger")}</Label>
                    <p className="mt-1 text-sm font-semibold text-foreground">{t("rl.day", { offset: r.offsetDays })}</p>
                  </div>
                  <div>
                    <Label>{t("rl.tone")}</Label>
                    <Select name={`rule_${r.id}_tone`} defaultValue={r.tone} className="mt-1">
                      <option value="friendly">{t("tone.friendly")}</option>
                      <option value="firm">{t("tone.firm")}</option>
                      <option value="final">{t("tone.final")}</option>
                    </Select>
                  </div>
                  <div>
                    <Label>{t("rl.recipients")}</Label>
                    <Input
                      name={`rule_${r.id}_recipients`}
                      defaultValue={r.recipients.join(", ")}
                      className="mt-1"
                      placeholder={t("rl.recipientsPh")}
                    />
                  </div>
                  <div className="flex flex-col gap-2 pt-1">
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name={`rule_${r.id}_enabled`} defaultChecked={r.enabled} className="h-4 w-4 rounded border-input" />
                      {t("rl.enabled")}
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name={`rule_${r.id}_requireApproval`} defaultChecked={r.requireApproval} className="h-4 w-4 rounded border-input" />
                      {t("rl.requireApproval")}
                    </label>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {r.requireApproval ? t("rl.hintApproval") : t("rl.hintAuto")}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}

        <div className="flex justify-end">
          <Button type="submit">{t("rl.save")}</Button>
        </div>
      </form>
    </div>
  );
}




