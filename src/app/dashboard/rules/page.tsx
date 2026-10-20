import { getReadyDb, db } from "@/db";
import { dunningRules } from "@/db/schema";
import { eq, asc } from "drizzle-orm";
import { FileWarning, RefreshCw, CalendarX, Ban } from "lucide-react";
import { saveRulesAction } from "@/app/actions";
import { Card, CardContent, CardHeader, CardTitle, Button, Select, Input, Label } from "@/components/ui";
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
  const rules = await db.select().from(dunningRules).orderBy(asc(dunningRules.category), asc(dunningRules.offsetDays));

  const byCategory = new Map<string, typeof rules>();
  for (const r of rules) {
    const list = byCategory.get(r.category) ?? [];
    list.push(r);
    byCategory.set(r.category, list);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t("rl.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("rl.sub")}</p>
      </div>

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


