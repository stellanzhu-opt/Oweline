"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, Clock3, Layers3 } from "lucide-react";
import { Badge, Card } from "@/components/ui";
import type { Lang } from "@/i18n";
import { cn } from "@/lib/utils";

type Playbook = { slug: string; category: string; title: string; summary: string; minutes: number; date: string };

export function PlaybookGrid({ items, lang }: { items: readonly Playbook[]; lang: Lang }) {
  const categories = ["All", ...Array.from(new Set(items.map((item) => item.category)))];
  const [active, setActive] = useState("All");
  const filtered = active === "All" ? items : items.filter((item) => item.category === active);
  return (
    <>
      <div className="mt-8 flex flex-wrap gap-2">
        {categories.map((category) => (
          <button key={category} type="button" onClick={() => setActive(category)} className={cn("rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors", active === category ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground hover:border-primary/30 hover:text-foreground")}>{category === "All" ? (lang === "zh" ? "全部" : "All") : category}</button>
        ))}
      </div>
      <div className="mt-6 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {filtered.map((item, index) => (
          <Link key={item.slug} href={`/playbooks/${item.slug}`}>
            <Card className="group h-full overflow-hidden transition-all duration-300 hover:-translate-y-1 hover:border-primary/30 hover:shadow-lg">
              <div className={cn("relative flex h-32 items-center justify-center overflow-hidden", index % 3 === 0 ? "bg-gradient-to-br from-primary/20 to-accent" : index % 3 === 1 ? "bg-gradient-to-br from-info/20 to-muted" : "bg-gradient-to-br from-warning/20 to-secondary")}>
                <div className="hero-grid absolute inset-0 opacity-30" />
                <Layers3 className="relative size-9 text-primary/70" />
              </div>
              <div className="p-5">
                <Badge variant="softPrimary">{item.category}</Badge>
                <h2 className="mt-3 text-lg font-bold tracking-tight group-hover:text-primary">{item.title}</h2>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.summary}</p>
                <div className="mt-4 flex items-center justify-between border-t border-border/70 pt-3 text-[11px] text-muted-foreground"><span className="flex items-center gap-1"><Clock3 className="size-3" />{item.minutes} min</span><ArrowUpRight className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" /></div>
              </div>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}
