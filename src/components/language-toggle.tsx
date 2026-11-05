"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, Globe2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { LANG_COOKIE } from "@/i18n/config";

const OPTIONS = [
  { value: "en", label: "English", short: "EN" },
  { value: "zh", label: "简体中文", short: "中文" },
] as const;

/** Cookie-backed language switcher. It refreshes in place, preserving route and query string. */
export function LanguageToggle({
  current,
  className,
  variant = "default",
}: {
  current: "en" | "zh";
  className?: string;
  variant?: "default" | "sidebar";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = OPTIONS.find((option) => option.value === current) ?? OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  function choose(lang: "en" | "zh") {
    setOpen(false);
    if (lang === current) return;
    // Remove the legacy generic cookie so it cannot leak language state from
    // another app running on localhost.
    document.cookie = "lang=; path=/; max-age=0; samesite=lax";
    document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    router.refresh();
  }

  return (
    <div ref={rootRef} className={cn("relative", className)}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Language: ${selected.label}`}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          variant === "sidebar"
            ? "border-sidebar-border bg-white/5 text-sidebar-foreground hover:bg-white/10"
            : "border-border bg-card/70 text-muted-foreground hover:border-primary/30 hover:bg-card hover:text-foreground"
        )}
      >
        <Globe2 className="size-3.5" />
        <span>{selected.short}</span>
        <ChevronDown className={cn("size-3 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label="Language"
          className="absolute right-0 top-11 z-50 min-w-40 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl animate-fade-slide"
        >
          {OPTIONS.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={current === option.value}
              onClick={() => choose(option.value)}
              className={cn(
                "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors",
                current === option.value
                  ? "bg-accent text-accent-foreground"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              <span>{option.label}</span>
              {current === option.value && <Check className="size-3.5" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
