"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowRight, Check, Minus, Sparkles } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { PRICING_COPY } from "@/content/pricing";
import type { Lang } from "@/i18n";
import { cn } from "@/lib/utils";

type TierId = "starter" | "growth" | "scale";

const TIERS: { id: TierId; price: number }[] = [
  { id: "starter", price: 49 },
  { id: "growth", price: 119 },
  { id: "scale", price: 249 },
];

export function PricingCalculator({ lang }: { lang: Lang }) {
  const copy = PRICING_COPY[lang];
  const [volume, setVolume] = useState(80_000);
  const recommended: TierId = volume <= 40_000 ? "starter" : volume <= 200_000 ? "growth" : "scale";

  const comparison = useMemo(() => [
    { label: copy.features.volume, values: ["$40k", "$200k", "$1M"] },
    { label: copy.features.invoices, values: [true, true, true] },
    { label: copy.features.triage, values: [true, true, true] },
    { label: copy.features.cadence, values: [true, true, true] },
    { label: copy.features.approvals, values: [true, true, true] },
    { label: copy.features.email, values: [true, true, true] },
    { label: copy.features.telegram, values: [true, true, true] },
    { label: copy.features.csv, values: [true, true, true] },
    { label: copy.features.rules, values: [copy.values.fourRules, copy.values.unlimitedRules, copy.values.unlimitedRules] },
    { label: copy.features.routing, values: [false, true, true] },
    { label: copy.features.domain, values: [false, copy.values.roadmap, copy.values.roadmap] },
    { label: copy.features.slack, values: [false, copy.values.roadmap, copy.values.roadmap] },
    { label: copy.features.ai, values: [false, copy.values.roadmap, copy.values.roadmap] },
    { label: copy.features.api, values: [false, false, copy.values.roadmap] },
    { label: copy.features.onboarding, values: [copy.values.standard, copy.values.standard, copy.values.priority] },
    { label: copy.features.priority, values: [false, true, true] },
    { label: copy.features.branding, values: [false, false, true] },
  ], [copy]);

  const usd = new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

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

      <div className="mt-10 grid gap-5 lg:grid-cols-3">
        {TIERS.map((tier) => {
          const selected = tier.id === recommended;
          return (
            <Card key={tier.id} className={cn("relative flex flex-col p-6 md:p-7", selected && "border-primary/50 ring-2 ring-primary/15")}>
              {selected && <Badge variant="softPrimary" className="absolute -top-3 left-6 gap-1"><Sparkles className="size-3" />{copy.recommended}</Badge>}
              <p className="text-lg font-bold capitalize">{tier.id}</p>
              <p className="mt-1 text-xs font-semibold text-primary">{copy.tiers[tier.id].cap}</p>
              <div className="mt-5 flex items-end gap-1"><span className="text-4xl font-bold tracking-tight">${tier.price}</span><span className="pb-1 text-sm text-muted-foreground">/mo</span></div>
              <p className="mt-3 min-h-12 text-sm leading-6 text-muted-foreground">{copy.tiers[tier.id].blurb}</p>
              <ul className="mt-6 flex-1 space-y-3 text-sm">
                {[copy.features.triage, copy.features.cadence, copy.features.approvals, tier.id === "starter" ? copy.values.fourRules : copy.values.unlimitedRules, tier.id === "starter" ? copy.features.email : copy.features.telegram].map((feature) => (
                  <li key={feature} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-success" /><span className="text-muted-foreground">{feature}</span></li>
                ))}
              </ul>
              <Link href="/signup" className="mt-7 block"><Button className="w-full">{copy.trialCta}<ArrowRight /></Button></Link>
              <p className="mt-3 text-center text-[10px] text-muted-foreground">{copy.cancel}</p>
            </Card>
          );
        })}
      </div>

      <div className="mt-20">
        <div className="text-center"><h2 className="text-2xl font-bold tracking-tight md:text-3xl">{copy.compareTitle}</h2><p className="mx-auto mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{copy.compareDescription}</p></div>
        <div className="mt-8 overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="sticky top-0 bg-muted/80 backdrop-blur">
              <tr><th className="px-5 py-4 text-left text-xs font-bold uppercase tracking-wide text-muted-foreground">{lang === "zh" ? "功能" : "Feature"}</th>{TIERS.map((tier) => <th key={tier.id} className="px-5 py-4 text-center text-xs font-bold capitalize">{tier.id}</th>)}</tr>
            </thead>
            <tbody>
              {comparison.map((row) => (
                <tr key={row.label} className="border-t border-border/70">
                  <td className="px-5 py-3.5 text-muted-foreground">{row.label}</td>
                  {row.values.map((value, index) => (
                    <td key={index} className="px-5 py-3.5 text-center">
                      {typeof value === "boolean" ? value ? <Check className="mx-auto size-4 text-success" /> : <Minus className="mx-auto size-4 text-muted-foreground/40" /> : <span className={cn("text-xs font-medium", value === copy.values.roadmap ? "text-warning" : "text-foreground")}>{value}</span>}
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
