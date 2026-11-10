"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CalendarClock, CheckCircle2, Info, X, Zap } from "lucide-react";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui";
import { dict, type DictKey } from "@/i18n/dict";
import type { Lang } from "@/i18n";
import type { Cycle, Tier } from "@/lib/billing/catalog";
import type { ChangeDirection } from "@/lib/billing/lifecycle";
import { cn } from "@/lib/utils";
import { requestPlanChangeAction } from "@/app/actions";

export interface PlanTargetOption {
  tier: Tier;
  cycle: Cycle;
  totalCents: number;
  perMonthCents: number;
  direction: ChangeDirection;
  effect: "immediate_after_payment" | "period_end";
  quote: {
    creditCents: number;
    chargeCents: number;
    netCents: number;
    remainingDays: number;
    totalDays: number;
  } | null;
  nextTermCents: number;
}

export interface ImpactItem {
  resourceType: string;
  resourceId: string;
  label: string;
  withinPlan: boolean;
}

const CYCLES: Cycle[] = ["month", "quarter", "year"];

function money(cents: number, lang: Lang): string {
  return new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", {
    style: "currency",
    currency: "USD",
  }).format(cents / 100);
}

function dateLabel(value: string | null | undefined, lang: Lang): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toLocaleDateString(lang === "zh" ? "zh-CN" : "en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function PlanChangePanel({
  lang,
  currentTier,
  currentCycle,
  selectedCycle,
  periodEndIso,
  snapshotVersion,
  targets,
  impactByTier,
  canChange,
  enabledDirections,
}: {
  lang: Lang;
  currentTier: Tier | null;
  currentCycle: Cycle | null;
  /** The cycle the whole page is quoting. It travels in the URL. */
  selectedCycle: Cycle;
  periodEndIso: string | null;
  snapshotVersion: number;
  targets: PlanTargetOption[];
  impactByTier: Record<string, ImpactItem[]>;
  canChange: boolean;
  /** Directions the current user may self-serve (for example "upgrade"). */
  enabledDirections: ChangeDirection[];
}) {
  const zh = lang === "zh";
  const t = (key: DictKey, params?: Record<string, string | number>) => {
    let text: string = dict[lang][key] ?? dict.en[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v));
    }
    return text;
  };

  const [openTarget, setOpenTarget] = useState<PlanTargetOption | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState("");

  const cycleTargets = useMemo(
    () => targets.filter((target) => target.cycle === selectedCycle),
    [targets, selectedCycle],
  );

  const anyChangeEnabled = enabledDirections.length > 0;

  function openDialog(target: PlanTargetOption) {
    setIdempotencyKey(
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    );
    setOpenTarget(target);
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>{t("bl.changeTitle")}</CardTitle>
              <CardDescription>{t("bl.changeHint")}</CardDescription>
            </div>
            <div role="radiogroup" className="flex flex-wrap gap-1 rounded-lg border border-border p-1">
              {CYCLES.map((option) => (
                <Link
                  key={option}
                  href={`/dashboard/billing?cycle=${option}`}
                  role="radio"
                  aria-checked={selectedCycle === option}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                    selectedCycle === option
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  )}
                >
                  {t(`bl.cycle.${option}` as DictKey)}
                </Link>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {!anyChangeEnabled && (
            <div className="rounded-xl border border-dashed border-warning/40 bg-warning/5 p-4 md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">
                    {zh ? "套餐变更暂由人工处理" : "Plan changes are handled by support"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {zh
                      ? "升级、降级与计费周期变更正在完成 Creem 测试环境验证。提交人工请求前不会自动扣款。"
                      : "Upgrades, downgrades and cycle changes are being verified in Creem test mode. Nothing is charged automatically until support confirms the change."}
                  </p>
                </div>
                <a href="mailto:support@oweline.com?subject=Oweline%20plan%20change">
                  <Button type="button" size="sm" variant="outline">
                    {zh ? "联系支持" : "Contact support"}
                  </Button>
                </a>
              </div>
            </div>
          )}
          {cycleTargets.map((target) => {
            const isCurrent =
              currentTier === target.tier && currentCycle === target.cycle;
            const upgrade = target.direction === "upgrade";
            const targetEnabled = canChange && enabledDirections.includes(target.direction);
            return (
              <div
                key={`${target.tier}-${target.cycle}`}
                className={cn(
                  "rounded-xl border border-border p-4",
                  isCurrent && "border-primary/40 bg-primary/5",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-base font-semibold capitalize">{target.tier}</p>
                  <Badge variant={upgrade ? "softPrimary" : "muted"}>
                    {upgrade ? t("bl.effectImmediate") : t("bl.effectPeriodEnd")}
                  </Badge>
                </div>
                <p className="mt-2 text-2xl font-bold">
                  {money(target.perMonthCents, lang)}
                  <span className="text-sm font-normal text-muted-foreground">
                    {zh ? " / 月" : " / mo"}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {zh ? `每期合计 ${money(target.totalCents, lang)}` : `${money(target.totalCents, lang)} per term`}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {isCurrent ? (
                    <Badge variant="success">{zh ? "当前套餐" : "Current plan"}</Badge>
                  ) : !enabledDirections.includes(target.direction) ? (
                    <a href="mailto:support@oweline.com?subject=Oweline%20plan%20change">
                      <Button type="button" size="sm" variant="outline">
                        {zh ? "联系支持" : "Contact support"}
                      </Button>
                    </a>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant={upgrade ? "default" : "outline"}
                      disabled={!targetEnabled}
                      onClick={() => openDialog(target)}
                    >
                      {upgrade
                        ? t("bl.actionUpgrade")
                        : target.direction === "downgrade"
                          ? t("bl.actionSchedule")
                          : t("bl.actionCycle")}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          <div className="rounded-xl border border-dashed border-border p-4 md:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-base font-semibold">Scale</p>
                <p className="text-xs text-muted-foreground">
                  {zh
                    ? "销售合同制：用量上限、专属对接人、安全与数据协议按合同约定。"
                    : "Contract-led: volume, a named contact, security and data terms are agreed in a contract."}
                </p>
              </div>
              <a href="mailto:support@oweline.com?subject=Oweline%20Scale">
                <Button type="button" size="sm" variant="outline">
                  {zh ? "联系销售" : "Contact sales"}
                </Button>
              </a>
            </div>
          </div>
        </CardContent>
      </Card>

      {openTarget ? (
        <ChangeDialog
          lang={lang}
          target={openTarget}
          currentTier={currentTier}
          currentCycle={currentCycle}
          periodEndIso={periodEndIso}
          snapshotVersion={snapshotVersion}
          idempotencyKey={idempotencyKey}
          impact={impactByTier[openTarget.tier] ?? []}
          onClose={() => setOpenTarget(null)}
        />
      ) : null}
    </div>
  );
}

function ChangeDialog({
  lang,
  target,
  currentTier,
  currentCycle,
  periodEndIso,
  snapshotVersion,
  idempotencyKey,
  impact,
  onClose,
}: {
  lang: Lang;
  target: PlanTargetOption;
  currentTier: Tier | null;
  currentCycle: Cycle | null;
  periodEndIso: string | null;
  snapshotVersion: number;
  idempotencyKey: string;
  impact: ImpactItem[];
  onClose: () => void;
}) {
  const zh = lang === "zh";
  const t = (key: DictKey, params?: Record<string, string | number>) => {
    let text: string = dict[lang][key] ?? dict.en[key] ?? key;
    if (params) {
      for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v));
    }
    return text;
  };
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const upgrade = target.direction === "upgrade";
  const quote = target.quote;
  const cycleLabel = t(`bl.cycle.${target.cycle}` as DictKey);
  const fromLabel = currentTier && currentCycle
    ? `${currentTier} · ${t(`bl.cycle.${currentCycle}` as DictKey)}`
    : "—";

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-border bg-card shadow-2xl"
      >
        <div className="relative border-b border-border bg-muted/35 px-6 py-5">
          <button
            ref={closeRef}
            type="button"
            aria-label={zh ? "关闭" : "Close"}
            className="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            onClick={onClose}
          >
            <X className="size-4" />
          </button>
          <span className="flex size-11 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
            {upgrade ? <Zap className="size-5" /> : <CalendarClock className="size-5" />}
          </span>
          <h2 id={titleId} className="mt-4 pr-8 text-xl font-bold tracking-tight">
            {upgrade
              ? t("bl.upgradeDialogTitle", { tier: target.tier, cycle: cycleLabel })
              : t("bl.scheduleDialogTitle", { tier: target.tier, cycle: cycleLabel })}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {fromLabel} → {target.tier} · {cycleLabel}
          </p>
        </div>

        <form action={requestPlanChangeAction} className="space-y-4 px-6 py-5">
          <input type="hidden" name="tier" value={target.tier} />
          <input type="hidden" name="cycle" value={target.cycle} />
          <input type="hidden" name="snapshotVersion" value={snapshotVersion} />
          <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

          {upgrade && quote ? (
            <>
              <div className="rounded-xl border border-border p-4">
                <p className="text-sm font-semibold">{t("bl.quoteEstimate")}</p>
                <dl className="mt-3 space-y-2 text-sm">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">
                      {t("bl.quoteCredit", { from: fromLabel })}
                    </dt>
                    <dd className="font-medium">−{money(quote.creditCents, lang)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-muted-foreground">
                      {t("bl.quoteCharge", { to: `${target.tier} · ${cycleLabel}` })}
                    </dt>
                    <dd className="font-medium">+{money(quote.chargeCents, lang)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-t border-border pt-2">
                    <dt className="font-medium">{t("bl.quoteTotal")}</dt>
                    <dd className="text-lg font-bold">{money(quote.netCents, lang)}</dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs leading-5 text-muted-foreground">{t("bl.quoteDisclaimer")}</p>
              </div>
              <p className="text-sm leading-6 text-muted-foreground">
                {t("bl.keepPeriodEnd", {
                  date: dateLabel(periodEndIso, lang),
                  cycle: cycleLabel,
                  amount: money(target.nextTermCents, lang),
                })}
              </p>
              <p className="flex items-start gap-2 rounded-xl border border-info/25 bg-info/10 p-3 text-sm text-info">
                <Info className="mt-0.5 size-4 shrink-0" />
                <span>{t("bl.upgradeGrantedOnPayment")}</span>
              </p>
            </>
          ) : (
            <>
              <div className="rounded-xl border border-border p-4 text-sm leading-6 text-muted-foreground">
                <p>{t("bl.scheduledNoChargeToday")}</p>
                <p className="mt-2">
                  {t("bl.scheduledPrice", {
                    date: dateLabel(periodEndIso, lang),
                    amount: money(target.nextTermCents, lang),
                  })}
                </p>
              </div>
              <p className="flex items-start gap-2 rounded-xl border border-warning/25 bg-warning/10 p-3 text-sm text-warning">
                <Info className="mt-0.5 size-4 shrink-0" />
                <span>{t("bl.scheduledRepayNotice", { date: dateLabel(periodEndIso, lang) })}</span>
              </p>
              {impact.length > 0 ? (
                <div className="rounded-xl border border-border p-4">
                  <p className="text-sm font-semibold">{t("bl.resourceImpact")}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {zh
                      ? "勾选要继续保留的资源，其余会在生效时被锁定（数据不会删除）。"
                      : "Tick the resources you want to keep. The rest are locked when the change takes effect; nothing is deleted."}
                  </p>
                  <ul className="mt-3 space-y-2">
                    {impact.map((item) => (
                      <li key={`${item.resourceType}:${item.resourceId}`}>
                        <label className="flex items-start gap-2 text-sm">
                          <input
                            type="checkbox"
                            name="retention"
                            value={`${item.resourceType}:${item.resourceId}`}
                            defaultChecked={item.withinPlan}
                            className="mt-1 size-4 rounded border-input"
                          />
                          <span className="min-w-0">
                            <span className="block truncate">{item.label}</span>
                            <span className="block text-xs text-muted-foreground">
                              {item.withinPlan
                                ? (zh ? "当前套餐可保留" : "Kept by your current plan")
                                : (zh ? "超出当前套餐上限" : "Over the current plan limit")}
                            </span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {target.direction === "cycle_change" ? (
                <p className="flex items-start gap-2 rounded-xl border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
                  <Info className="mt-0.5 size-4 shrink-0" />
                  <span>{t("bl.crossCycleHint")}</span>
                </p>
              ) : null}
            </>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={onClose}>
              {zh ? "取消" : "Cancel"}
            </Button>
            <Button type="submit">
              {upgrade
                ? t("bl.actionUpgrade")
                : target.direction === "downgrade"
                  ? t("bl.actionSchedule")
                  : t("bl.actionCycle")}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

export { CheckCircle2 };
