"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Calculator, CircleDollarSign } from "lucide-react";
import { Button, Card } from "@/components/ui";
import { HOME_COPY } from "@/content/home";
import type { Lang } from "@/i18n";

export function RoiCalculator({ lang }: { lang: Lang }) {
  const copy = HOME_COPY[lang].roi;
  const [volume, setVolume] = useState(120_000);
  const [rate, setRate] = useState(15);

  const values = useMemo(() => {
    const monthly = Math.round(volume * (rate / 100));
    const annual = monthly * 12;
    const planCost = 119 * 12;
    const roi = planCost > 0 ? Math.round((annual / planCost) * 10) / 10 : 0;
    return { monthly, annual, roi };
  }, [volume, rate]);

  const usd = (value: number) => new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value);

  return (
    <div className="grid gap-6 lg:grid-cols-[1.1fr_.9fr]">
      <Card className="p-6 md:p-8">
        <div className="mb-8 flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><Calculator className="size-5" /></span>
          <div><p className="font-semibold">{copy.title}</p><p className="mt-1 text-sm text-muted-foreground">{copy.description}</p></div>
        </div>
        <label className="block">
          <span className="flex items-center justify-between text-sm font-medium"><span>{copy.volumeLabel}</span><strong className="tabular-nums text-primary">{usd(volume)}</strong></span>
          <input
            type="range"
            min={10_000}
            max={1_000_000}
            step={10_000}
            value={volume}
            onChange={(event) => setVolume(Number(event.target.value))}
            className="mt-4 h-2 w-full cursor-pointer appearance-none rounded-full bg-muted accent-primary"
          />
        </label>
        <label className="mt-7 block">
          <span className="flex items-center justify-between text-sm font-medium"><span>{copy.rateLabel}</span><strong className="tabular-nums text-primary">{rate}%</strong></span>
          <input
            type="range"
            min={5}
            max={35}
            step={1}
            value={rate}
            onChange={(event) => setRate(Number(event.target.value))}
            className="mt-4 h-2 w-full cursor-pointer appearance-none rounded-full bg-muted accent-primary"
          />
        </label>
        <p className="mt-7 text-xs leading-5 text-muted-foreground">{copy.assumptions}</p>
      </Card>
      <div className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/15 via-card to-accent p-6 text-foreground shadow-lg md:p-8">
        <div aria-hidden className="absolute -right-12 -top-12 size-44 rounded-full bg-primary/20 blur-3xl" />
        <CircleDollarSign className="relative size-7 text-primary" />
        <div className="relative mt-8">
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted-foreground">{copy.recovered}</p>
          <p className="mt-2 text-4xl font-bold tracking-tight tabular-nums">{usd(values.monthly)}</p>
        </div>
        <div className="relative mt-7 grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-border/70 bg-background/45 p-3.5 backdrop-blur">
            <p className="text-[11px] text-muted-foreground">{copy.annual}</p>
            <p className="mt-1 text-lg font-bold tabular-nums">{usd(values.annual)}</p>
          </div>
          <div className="rounded-xl border border-border/70 bg-background/45 p-3.5 backdrop-blur">
            <p className="text-[11px] text-muted-foreground">{copy.roi}</p>
            <p className="mt-1 text-lg font-bold tabular-nums">{values.roi}×</p>
          </div>
        </div>
        <Link href="/audit" className="relative mt-7 block"><Button className="w-full">{HOME_COPY[lang].cta.primary}<ArrowUpRight /></Button></Link>
      </div>
    </div>
  );
}


