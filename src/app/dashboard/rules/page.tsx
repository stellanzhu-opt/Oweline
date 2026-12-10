import { redirect } from "next/navigation";
import { getReadyDb, db } from "@/db";
import { dunningRules, dunningEvents, invoices, paymentFailures } from "@/db/schema";
import { eq, asc, and, inArray } from "drizzle-orm";
import { getSessionOrg } from "@/lib/org";
import { FileWarning, RefreshCw, CalendarX, Ban } from "lucide-react";
import { createRuleAction, saveRulesAction, toggleAutoApproveAction, addPreDueRemindersAction } from "@/app/actions";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, Button, Select, Input, Label, Badge } from "@/components/ui";
import { getLang, createT, type DictKey } from "@/i18n";
import { getRecentRecoverySummary, getRecoveryByCategory } from "@/lib/reports/recovery-summary";
import { RecoverySummaryPanel } from "@/components/recovery-summary";
import { formatMoney } from "@/lib/utils";
import { canDelegateCategory } from "@/lib/plans/delegation";
import { getOrgTier } from "@/lib/plans/plan";
import { UpgradeGate } from "@/components/upgrade-gate";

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

export default async function RulesPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await getReadyDb();
  const sp = await searchParams;
  const lang = await getLang();
  const t = createT(lang);
  const so = await getSessionOrg();
  if (!so) redirect("/login");
  const recovery = await getRecentRecoverySummary(so.org.id);
  const paidByLedger = recovery?.basis === "ledger" ? await getRecoveryByCategory(so.org.id, recovery) : null;
  const rules = await db.select().from(dunningRules).where(eq(dunningRules.orgId, so.org.id)).orderBy(asc(dunningRules.category), asc(dunningRules.offsetDays));
  const { tier } = await getOrgTier(so.org.id);
  // Rules left disabled because the current plan caps rules per category. They
  // are preserved (never deleted) so an upgrade can restore them.
  const overCapCount = Number.isFinite(tier.maxRulesPerCategory)
    ? rules.filter((rule) => !rule.enabled).length
    : 0;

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

      {recovery && <RecoverySummaryPanel summary={recovery} zh={lang === "zh"} />}
      {overCapCount > 0 && (
        <div className="rounded-lg border border-warning/25 bg-warning/10 p-4 text-sm text-warning">
          {t("rl.overCapNotice", { count: overCapCount, cap: tier.maxRulesPerCategory })}
        </div>
      )}

      {sp.error === "autosend_confirm" && (
        <div className="rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-sm text-warning">
          {lang === "zh" ? "启用自动发送前，请先勾选两项确认。" : "Tick both confirmations before enabling automatic sending."}
        </div>
      )}
      {sp.error === "autosend_identity" && (
        <div className="rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-sm text-warning">
          {lang === "zh" ? "启用自动发送前，请先在设置中完成品牌名与已验证的 Reply-To 邮箱。" : "Set your brand name and a verified Reply-To email in Settings before enabling automatic sending."}
        </div>
      )}
      {sp.error === "autosend_no_rules" && (
        <div className="rounded-xl border border-warning/25 bg-warning/10 px-4 py-3 text-sm text-warning">
          {lang === "zh" ? "该类别没有启用的规则，无法授权自动发送。" : "No enabled rules in this category; nothing to authorize."}
        </div>
      )}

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
            const canDelegate = canDelegateCategory(sent, paid);
            return (
              <div key={cat} className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <p className="text-sm font-medium capitalize">{cat.replace("_", " ")}</p>
                  <p className="text-xs text-muted-foreground">{sent} {lang === "zh" ? "已发送" : "sent"} · {paid} {lang === "zh" ? "付款前观察到邮件（Legacy）" : "payments after an observed email (Legacy)"}</p>
                  {paidByLedger && <p className="text-xs text-muted-foreground">{lang === "zh" ? "关联付款（台账）" : "Associated payments (ledger)"} · {paidByLedger.filter((row) => row.category === cat).map((row) => formatMoney(Number(row.amount), row.currency)).join(" / ") || "—"}</p>}
                </div>
                {anyApproval ? (
                  canDelegate ? (
                  <details className="min-w-0">
                    <summary className="inline-flex cursor-pointer list-none items-center rounded-md border border-input px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-muted">
                      {t("rl.autoBtn")}
                    </summary>
                    <div className="mt-2 max-w-sm rounded-lg border border-border bg-card p-3 text-left">
                      <p className="text-xs font-semibold text-foreground">{t("rl.autoScopeTitle")}</p>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">{t("rl.autoScopeBody")}</p>
                      <form action={toggleAutoApproveAction} className="mt-3 space-y-2">
                        <input type="hidden" name="category" value={cat} />
                        <input type="hidden" name="enable" value="1" />
                        <label className="flex items-start gap-2 text-xs text-muted-foreground">
                          <input type="checkbox" name="confirmAutomate" className="mt-0.5 h-4 w-4 shrink-0 rounded border-input" required />
                          <span>{t("rl.autoConfirmInstruct")}</span>
                        </label>
                        <label className="flex items-start gap-2 text-xs text-muted-foreground">
                          <input type="checkbox" name="confirmResponsibility" className="mt-0.5 h-4 w-4 shrink-0 rounded border-input" required />
                          <span>{t("rl.autoConfirmResponsibility")}</span>
                        </label>
                        <Button type="submit" variant="outline" size="sm" className="w-full">{t("rl.autoConfirmBtn")}</Button>
                      </form>
                    </div>
                  </details>
                  ) : (
                    <Button type="button" variant="outline" size="sm" disabled title={t("rl.delegNeed")}>
                      {t("rl.autoBtn")}
                    </Button>
                  )
                ) : (
                  <Badge variant="success">{t("rl.autoBadge")}</Badge>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("rl.addTitle")}</CardTitle>
          <CardDescription>{t("rl.addDesc")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form action={addPreDueRemindersAction} className="mb-4">
            <Button type="submit" variant="outline" size="sm">{t("rl.addPreDue")}</Button>
            <p className="mt-1 text-[11px] text-muted-foreground">{t("rl.preDueHint")}</p>
          </form>
          <form action={createRuleAction} className="grid items-end gap-3 md:grid-cols-[1.1fr_.9fr_.7fr_.7fr_auto]">
            <div>
              <Label htmlFor="new-rule-category">{t("rl.category")}</Label>
              <Select id="new-rule-category" name="category" className="mt-1" defaultValue="invoice_unpaid">
                <option value="invoice_unpaid">{t("rl.cat_invoice_unpaid")}</option>
                <option value="soft">{t("rl.cat_soft")}</option>
                <option value="expired">{t("rl.cat_expired")}</option>
                <option value="hard">{t("rl.cat_hard")}</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="new-rule-trigger">{t("rl.triggerTiming")}</Label>
              <Select id="new-rule-trigger" name="trigger" className="mt-1" defaultValue="after_failure">
                <option value="after_failure">{t("rl.triggerAfter")}</option>
                <option value="before_due">{t("rl.triggerBefore")}</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="new-rule-offset">{t("rl.offset")}</Label>
              <Input id="new-rule-offset" name="offsetDays" type="number" min={1} max={180} defaultValue={3} className="mt-1" required />
              <p className="mt-1 text-[10px] text-muted-foreground">{t("rl.offsetHelp")}</p>
            </div>
            <div>
              <Label htmlFor="new-rule-tone">{t("rl.tone")}</Label>
              <Select id="new-rule-tone" name="tone" className="mt-1" defaultValue="firm">
                <option value="friendly">{t("tone.friendly")}</option>
                <option value="firm">{t("tone.firm")}</option>
                <option value="final">{t("tone.final")}</option>
              </Select>
            </div>
            <Button type="submit">{t("rl.add")}</Button>
            <div className="md:col-span-5">
              <ConditionFields prefix="" enabled={tier.ruleConditions} t={t} lang={lang} currentPlan={tier.label} />
            </div>
          </form>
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
                    <p className="mt-1 text-sm font-semibold text-foreground">
                      {r.trigger === "before_due"
                        ? t("rl.daysBefore", { count: Math.abs(r.offsetDays) })
                        : t("rl.day", { offset: r.offsetDays })}
                    </p>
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
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {r.requireApproval ? t("rl.hintApproval") : t("rl.hintAuto")}
                  </p>
                  <div className="sm:col-span-2 lg:col-span-5">
                    <ConditionFields
                      prefix={`rule_${r.id}_`}
                      enabled={tier.ruleConditions}
                      t={t}
                      lang={lang}
                      currentPlan={tier.label}
                      defaultValue={{
                        minAmountCents: r.minAmountCents,
                        maxAmountCents: r.maxAmountCents,
                        customerScope: r.customerScope,
                        metadataKey: r.metadataKey,
                        metadataValue: r.metadataValue,
                      }}
                    />
                  </div>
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






interface ConditionDefaults {
  minAmountCents: number | null;
  maxAmountCents: number | null;
  customerScope: string;
  metadataKey: string | null;
  metadataValue: string | null;
}

/**
 * Growth-only segmentation editor. Rendered disabled for Starter so the
 * capability is visible (and clearly worth upgrading for) without being usable.
 * Server-side validation is the actual boundary.
 */
function ConditionFields({
  prefix,
  enabled,
  t,
  lang,
  currentPlan,
  defaultValue,
}: {
  prefix: string;
  enabled: boolean;
  t: ReturnType<typeof createT>;
  lang: "en" | "zh";
  currentPlan: string;
  defaultValue?: ConditionDefaults;
}) {
  const d = defaultValue ?? {
    minAmountCents: null,
    maxAmountCents: null,
    customerScope: "any",
    metadataKey: null,
    metadataValue: null,
  };
  const dollars = (cents: number | null) => (cents === null ? "" : String(cents / 100));

  return (
    <div className="space-y-2">
      {!enabled && (
        <UpgradeGate
          lang={lang}
          currentPlan={currentPlan}
          requiredPlan="Growth"
          featureName={lang === "zh" ? "条件分段" : "Segment conditions"}
          description={lang === "zh"
            ? "按金额、客户类型和 Stripe metadata 控制规则匹配范围。规则编辑器会保持可见，但 Starter 不能保存这些条件。"
            : "Match rules by amount, customer type and Stripe metadata. The editor remains visible, but Starter cannot save these conditions."}
          highlights={lang === "zh"
            ? ["金额区间", "新客户/老客户", "Stripe metadata"]
            : ["Amount ranges", "New or existing customers", "Stripe metadata"]}
          compact
        />
      )}
      <fieldset disabled={!enabled} className="grid gap-3 rounded-lg border border-dashed border-border/70 p-3 sm:grid-cols-2 lg:grid-cols-5">
      <div className="sm:col-span-2 lg:col-span-5">
        <p className="text-xs font-semibold text-foreground">{t("rl.conditions")}</p>
        <p className="text-[11px] text-muted-foreground">
          {enabled ? t("rl.conditionsHint") : t("rl.conditionsLocked")}
        </p>
      </div>
      <div>
        <Label htmlFor={`${prefix}minAmount`} className="text-xs">{t("rl.minAmount")}</Label>
        <Input
          id={`${prefix}minAmount`}
          name={`${prefix}minAmount`}
          type="number"
          min={0}
          step="0.01"
          defaultValue={dollars(d.minAmountCents)}
          disabled={!enabled}
          className="mt-1"
        />
      </div>
      <div>
        <Label htmlFor={`${prefix}maxAmount`} className="text-xs">{t("rl.maxAmount")}</Label>
        <Input
          id={`${prefix}maxAmount`}
          name={`${prefix}maxAmount`}
          type="number"
          min={0}
          step="0.01"
          defaultValue={dollars(d.maxAmountCents)}
          disabled={!enabled}
          className="mt-1"
        />
      </div>
      <div>
        <Label htmlFor={`${prefix}customerScope`} className="text-xs">{t("rl.scope")}</Label>
        <Select
          id={`${prefix}customerScope`}
          name={`${prefix}customerScope`}
          defaultValue={d.customerScope}
          disabled={!enabled}
          className="mt-1"
        >
          <option value="any">{t("rl.scope.any")}</option>
          <option value="new">{t("rl.scope.new")}</option>
          <option value="existing">{t("rl.scope.existing")}</option>
        </Select>
      </div>
      <div>
        <Label htmlFor={`${prefix}metadataKey`} className="text-xs">{t("rl.metadataKey")}</Label>
        <Input
          id={`${prefix}metadataKey`}
          name={`${prefix}metadataKey`}
          defaultValue={d.metadataKey ?? ""}
          disabled={!enabled}
          className="mt-1"
          placeholder="plan"
        />
      </div>
      <div>
        <Label htmlFor={`${prefix}metadataValue`} className="text-xs">{t("rl.metadataValue")}</Label>
        <Input
          id={`${prefix}metadataValue`}
          name={`${prefix}metadataValue`}
          defaultValue={d.metadataValue ?? ""}
          disabled={!enabled}
          className="mt-1"
          placeholder="enterprise"
        />
      </div>
      </fieldset>
    </div>
  );
}


