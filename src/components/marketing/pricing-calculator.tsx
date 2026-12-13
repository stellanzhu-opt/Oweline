"use client";

import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { ArrowRight, Check, Minus, Sparkles } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { PRICING_COPY } from "@/content/pricing";
import type { Lang } from "@/i18n";
import { cn } from "@/lib/utils";
import { PAID_TIER_IDS, type PaidTierId } from "@/lib/plans/gating";
import {
  CATALOG,
  CYCLES,
  savings,
  vsQuarterly,
  type Cycle,
} from "@/lib/billing/catalog";

const DEFAULT_CYCLE: Cycle = "quarter";

export function PricingCalculator({ lang }: { lang: Lang }) {
  const copy = PRICING_COPY[lang];
  const [volume, setVolume] = useState(80_000);
  const [cycle, setCycle] = useState<Cycle>(DEFAULT_CYCLE);
  const cycleGroupId = useId();
  const recommended: PaidTierId = volume <= 40_000 ? "starter" : volume <= 200_000 ? "growth" : "scale";

  const usd = useMemo(
    () => new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    }),
    [lang],
  );

  const comparison = useMemo(() => [
    { label: copy.features.volume, values: ["$40k", "$200k", copy.values.customVolume] },
    { label: copy.features.conditions, values: [false, true, true] },
    { label: copy.features.domain, values: [false, copy.values.oneDomain, copy.values.threeDomains] },
    { label: copy.features.mailboxes, values: [false, copy.values.oneMailbox, copy.values.threeMailboxes] },
    { label: copy.features.smtp, values: [false, copy.values.inviteOnly, copy.values.inviteOnly] },
    { label: copy.features.byoEsp, values: [false, false, copy.values.contractOnly] },
    { label: copy.features.connections, values: [copy.values.oneAccount, copy.values.threeAccounts, copy.values.tenAccounts] },
    { label: copy.features.recipients, values: [copy.values.threeRecipients, copy.values.tenRecipients, copy.values.twentyRecipients] },
    { label: copy.features.slack, values: [false, true, true] },
    { label: copy.features.reportExport, values: [false, true, true] },
    { label: copy.features.approvals, values: [true, true, true] },
    { label: copy.features.email, values: [copy.values.approvalRequired, copy.values.approvalRequired, copy.values.approvalRequired] },
    { label: copy.features.csv, values: [true, true, true] },
    { label: copy.features.delegation, values: [true, true, true] },
  ], [copy]);

  return (
    <>
      <Card className="mx-auto mt-10 max-w-3xl border-primary/20 bg-card/80 p-6 shadow-lg md:p-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <label htmlFor="volume" className="text-sm font-semibold text-foreground">{copy.volumeLabel}</label>
            <p className="mt-1 text-xs text-muted-foreground">{copy.recommended}: <span className="font-semibold capitalize text-primary">{recommended}</span></p>
          </div>
          <p className="text-2xl font-bold tabular-nums text-primary">{usd.format(volume)}</p>
        </div>
        <input
          id="volume"
          type="range"
          min={10_000}
          max={1_000_000}
          step={10_000}
          value={volume}
          onChange={(event) => setVolume(Number(event.target.value))}
          className="mt-5 h-2 w-full cursor-pointer appearance-none rounded-full bg-muted accent-primary"
        />
        <div className="mt-2 flex justify-between text-[10px] text-muted-foreground"><span>$10k</span><span>$250k</span><span>$1M</span></div>
      </Card>

      <fieldset className="mx-auto mt-10 max-w-3xl">
        <legend className="sr-only">{copy.cycleTitle}</legend>
        <div
          role="radiogroup"
          aria-labelledby={`${cycleGroupId}-label`}
          className="grid gap-2 rounded-2xl border border-border bg-card p-2 sm:grid-cols-3"
        >
          <span id={`${cycleGroupId}-label`} className="sr-only">{copy.cycleTitle}</span>
          {CYCLES.map((option) => {
            const selected = cycle === option;
            const isDefault = option === DEFAULT_CYCLE;
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setCycle(option)}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-xl px-4 py-3 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  selected ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted",
                )}
              >
                <span className="font-semibold">{copy.cycles[option]}</span>
                {option !== "month" && (
                  <span className={cn("text-[11px]", selected ? "text-primary-foreground/85" : "text-success")}>
                    {copy.saveOff.replace("{pct}", String(savings("starter", option).pctOff))}
                  </span>
                )}
                {isDefault && !selected && <span className="sr-only">{copy.bestValue}</span>}
              </button>
            );
          })}
        </div>
        <p aria-live="polite" className="mt-3 text-center text-xs text-muted-foreground">
          {copy.refundNote}{" "}
          <Link href="/refund" className="underline underline-offset-2 hover:text-foreground">
            {lang === "zh" ? "退款政策" : "Refund Policy"}
          </Link>
        </p>
      </fieldset>

      <div className="mt-8 grid gap-5 lg:grid-cols-3">
        {PAID_TIER_IDS.map((tierId) => {
          const selected = tierId === recommended;
          const salesLed = tierId === "scale";
          const plan = salesLed ? null : savings(tierId, cycle);
          const monthly = salesLed ? null : CATALOG[tierId].month;
          const showSavings = plan && cycle !== "month";
          return (
            <Card key={tierId} className={cn("relative flex flex-col p-6 md:p-7", selected && "border-primary/50 ring-2 ring-primary/15")}>
              {selected && <Badge variant="softPrimary" className="absolute -top-3 left-6 gap-1"><Sparkles className="size-3" />{copy.recommended}</Badge>}
              <div className="flex items-center justify-between">
                <p className="text-lg font-bold capitalize">{tierId}</p>
                {cycle === "year" && !salesLed && <Badge variant="info">{copy.bestValue}</Badge>}
              </div>
              <p className="mt-1 text-xs font-semibold text-primary">{copy.tiers[tierId].cap}</p>

              <div className="mt-5 flex items-end gap-2">
                {salesLed || !plan ? (
                  <span className="text-3xl font-bold tracking-tight">{copy.values.contactSales}</span>
                ) : (
                  <>
                    <span className="text-4xl font-bold tracking-tight">{usd.format(plan.perMonthCents / 100)}</span>
                    <span className="pb-1 text-sm text-muted-foreground">{copy.perMonthShort}</span>
                    {cycle !== "month" && monthly && (
                      <span className="pb-1 text-sm text-muted-foreground line-through">{usd.format(monthly / 100)}</span>
                    )}
                  </>
                )}
              </div>

              {showSavings && plan && (
                <div className="mt-2 space-y-1 text-xs font-medium text-success">
                  <p>
                    {copy.saveOff.replace("{pct}", String(plan.pctOff))} · {usd.format(plan.savedTotalCents / 100)}
                  </p>
                  {cycle === "year" && (
                    <>
                      <p>{copy.monthsFree.replace("{months}", String(plan.freeMonths))}</p>
                      <p className="text-muted-foreground">
                        {copy.vsQuarterly.replace("{amount}", usd.format(vsQuarterly(tierId as "starter" | "growth") / 100))}
                      </p>
                    </>
                  )}
                </div>
              )}

              {!salesLed && plan && (
                <p className="mt-3 text-xs text-muted-foreground">
                  {cycle === "month"
                    ? `${usd.format(plan.perMonthCents / 100)} ${copy.perMonthShort}`
                    : (cycle === "quarter" ? copy.billedQuarterly : copy.billedAnnually)
                      .replace("{amount}", usd.format(CATALOG[tierId][cycle] / 100))}
                </p>
              )}

              <p className="mt-3 min-h-12 text-sm leading-6 text-muted-foreground">{copy.tiers[tierId].blurb}</p>
              <ul className="mt-6 flex-1 space-y-3 text-sm">
                {copy.tierBullets[tierId].map((feature) => (
                  <li key={feature} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" /><span className="text-muted-foreground">{feature}</span></li>
                ))}
              </ul>
              {salesLed
                ? <a href="mailto:support@oweline.com?subject=Oweline%20Scale" className="mt-7 block"><Button className="w-full" variant="outline">{copy.values.contactSales}<ArrowRight /></Button></a>
                : <Link href={`/signup?plan=${tierId}&cycle=${cycle}`} className="mt-7 block"><Button className="w-full">{copy.trialCta}<ArrowRight /></Button></Link>}
              <p className="mt-3 text-center text-[10px] text-muted-foreground">{copy.cancel}</p>
            </Card>
          );
        })}
      </div>

      <div className="mt-20">
        <div className="text-center"><h2 className="text-2xl font-bold tracking-tight md:text-3xl">{copy.compareTitle}</h2><p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{copy.compareDescription}</p></div>
        <div tabIndex={0} role="region" aria-label={copy.compareTitle} className="mt-8 overflow-x-auto rounded-xl border border-border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="sticky top-0 bg-muted/80 backdrop-blur">
              <tr><th className="px-5 py-4 text-left text-xs font-bold uppercase tracking-wide text-muted-foreground">{lang === "zh" ? "功能" : "Feature"}</th>{PAID_TIER_IDS.map((tierId) => <th key={tierId} className="px-5 py-4 text-center text-xs font-bold capitalize">{tierId}</th>)}</tr>
            </thead>
            <tbody>
              {comparison.map((row) => (
                <tr key={row.label} className="border-t border-border/70">
                  <td className="px-5 py-3.5 text-muted-foreground">{row.label}</td>
                  {row.values.map((value, index) => (
                    <td key={index} className="px-5 py-3.5 text-center">
                      {typeof value === "boolean" ? <>
                        <span className="sr-only">{value ? copy.values.included : copy.values.notIncluded}</span>
                        {value ? <Check className="mx-auto size-4 text-success" aria-hidden /> : <Minus className="mx-auto size-4 text-muted-foreground/40" aria-hidden />}
                      </> : <span className={cn("text-xs font-medium", value === copy.values.approvalRequired ? "text-warning" : "text-foreground")}>{value}</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="mt-16 grid gap-5 rounded-2xl border border-border bg-card p-6 md:grid-cols-[.8fr_1.2fr] md:p-8">
        <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-primary">{copy.faqTitle}</p><h2 className="mt-3 text-2xl font-bold tracking-tight">{copy.bottomTitle}</h2><p className="mt-3 text-sm leading-6 text-muted-foreground">{copy.bottomText}</p><Link href="/audit" className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">{copy.bottomCta}<ArrowRight className="size-4" /></Link></div>
        <div className="divide-y divide-border">
          {copy.faq.map((item) => <details key={item.q} className="group py-4"><summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold">{item.q}<span className="text-muted-foreground transition-transform group-open:rotate-45">+</span></summary><p className="pt-2 text-sm leading-6 text-muted-foreground">{item.a}</p></details>)}
        </div>
      </div>
    </>
  );
}


