"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, CheckCircle2, LockKeyhole, X } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { cn } from "@/lib/utils";
import type { Lang } from "@/i18n";

type UpgradePlan = "Growth" | "Scale";

export function UpgradeGate({
  lang,
  currentPlan,
  requiredPlan,
  featureName,
  description,
  highlights = [],
  compact = false,
  className,
}: {
  lang: Lang;
  currentPlan: string;
  requiredPlan: UpgradePlan;
  featureName: string;
  description: string;
  highlights?: string[];
  compact?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const zh = lang === "zh";

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const targetHref = requiredPlan === "Scale"
    ? "mailto:support@oweline.com?subject=Oweline%20Scale"
    : "/dashboard/billing?cycle=quarter";

  return (
    <>
      <div
        data-upgrade-gate
        className={cn(
          "relative overflow-hidden rounded-xl border border-primary/20 bg-[linear-gradient(135deg,rgba(206,75,35,.08),rgba(255,255,255,.02)_48%,rgba(206,75,35,.04))] p-4",
          compact && "flex flex-wrap items-center justify-between gap-3 p-3",
          className,
        )}
      >
        <div className={cn("flex items-start gap-3", compact && "min-w-0 flex-1")}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary">
            <LockKeyhole className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-foreground">{featureName}</p>
              <Badge variant="softPrimary">{requiredPlan}</Badge>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={cn("mt-3", compact && "mt-0 shrink-0")}
          onClick={() => setOpen(true)}
        >
          {zh ? "查看解锁条件" : "View upgrade options"}
          <ArrowUpRight className="size-3.5" />
        </Button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.currentTarget === event.target) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
          >
            <div className="relative border-b border-border bg-muted/35 px-6 py-5">
              <button
                ref={closeRef}
                type="button"
                aria-label={zh ? "关闭升级提示" : "Close upgrade prompt"}
                className="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                onClick={() => setOpen(false)}
              >
                <X className="size-4" />
              </button>
              <span className="flex size-11 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
                <LockKeyhole className="size-5" />
              </span>
              <h2 id={titleId} className="mt-4 pr-8 text-xl font-bold tracking-tight">
                {zh ? `升级至 ${requiredPlan} 解锁` : `Unlock with ${requiredPlan}`}
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{featureName}</p>
            </div>
            <div className="space-y-4 px-6 py-5">
              <p className="text-sm leading-6 text-muted-foreground">{description}</p>
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="muted">{zh ? `当前：${currentPlan}` : `Current: ${currentPlan}`}</Badge>
                <Badge variant="softPrimary">{zh ? `需要：${requiredPlan}` : `Required: ${requiredPlan}`}</Badge>
              </div>
              {highlights.length > 0 && (
                <ul className="space-y-2 rounded-xl border border-border bg-muted/25 p-4 text-sm">
                  {highlights.map((highlight) => (
                    <li key={highlight} className="flex gap-2 text-muted-foreground">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                      <span>{highlight}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  {zh ? "暂不升级" : "Not now"}
                </Button>
                <Link href={targetHref}>
                  <Button type="button">
                    {requiredPlan === "Scale"
                      ? (zh ? "联系销售" : "Contact sales")
                      : (zh ? "查看 Growth 订阅" : "View Growth plan")}
                    <ArrowUpRight className="size-3.5" />
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
