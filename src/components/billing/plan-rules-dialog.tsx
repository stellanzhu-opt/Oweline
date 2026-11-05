"use client";

import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { dict, type DictKey } from "@/i18n/dict";
import type { Lang } from "@/i18n";

/**
 * The full change rules, always one click away from the buttons that apply
 * them. A customer should never have to guess when a change takes effect or
 * what it costs.
 */
export function PlanRulesDialog({ lang }: { lang: Lang }) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const zh = lang === "zh";
  const t = (key: DictKey) => dict[lang][key] ?? dict.en[key] ?? key;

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

  const rules: Array<{ title: DictKey; body: DictKey }> = [
    { title: "bl.ruleUpgrade", body: "bl.ruleUpgradeBody" },
    { title: "bl.ruleDowngrade", body: "bl.ruleDowngradeBody" },
    { title: "bl.ruleCycle", body: "bl.ruleCycleBody" },
    { title: "bl.ruleTrial", body: "bl.ruleTrialBody" },
  ];

  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        {t("bl.rulesButton")}
      </Button>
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
            className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-border bg-card shadow-2xl"
          >
            <div className="relative border-b border-border bg-muted/35 px-6 py-5">
              <button
                ref={closeRef}
                type="button"
                aria-label={zh ? "关闭规则说明" : "Close change rules"}
                className="absolute right-4 top-4 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                onClick={() => setOpen(false)}
              >
                <X className="size-4" />
              </button>
              <h2 id={titleId} className="pr-8 text-xl font-bold tracking-tight">
                {t("bl.rulesTitle")}
              </h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">{t("bl.rulesIntro")}</p>
            </div>
            <div className="space-y-4 px-6 py-5">
              {rules.map((rule) => (
                <section key={rule.title} className="rounded-xl border border-border p-4">
                  <Badge variant="softPrimary" className="mb-2">{t(rule.title)}</Badge>
                  <p className="text-sm leading-6 text-muted-foreground">{t(rule.body)}</p>
                </section>
              ))}
              <div className="flex justify-end">
                <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                  {zh ? "知道了" : "Got it"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
