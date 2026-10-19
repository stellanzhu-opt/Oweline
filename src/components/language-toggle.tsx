"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { value: "en", label: "EN", title: "English" },
  { value: "zh", label: "中文", title: "简体中文" },
] as const;

/** Language switcher: writes the `lang` cookie and refreshes server components. */
export function LanguageToggle({ current, className }: { current: "en" | "zh"; className?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function choose(lang: "en" | "zh") {
    if (lang === current) return;
    document.cookie = `lang=${lang}; path=/; max-age=31536000; samesite=lax`;
    startTransition(() => router.refresh());
  }

  return (
    <div
      role="group"
      aria-label="Language / 语言"
      className={cn("inline-flex items-center rounded-lg border border-gray-200 bg-white p-0.5 text-xs", className)}
    >
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          disabled={pending}
          onClick={() => choose(o.value)}
          className={cn(
            "rounded-md px-2.5 py-1 font-medium transition-colors disabled:opacity-50",
            current === o.value ? "bg-indigo-600 text-white" : "text-gray-600 hover:text-gray-900"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
