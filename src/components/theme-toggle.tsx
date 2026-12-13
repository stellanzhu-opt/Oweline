"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "cr-theme";

export function ThemeToggle({
  className,
  variant = "marketing",
  label = "Toggle light and dark theme",
}: {
  className?: string;
  variant?: "marketing" | "sidebar";
  label?: string;
}) {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggle() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    document.documentElement.style.colorScheme = next ? "dark" : "light";
    try {
      localStorage.setItem(STORAGE_KEY, next ? "dark" : "light");
    } catch {
      // Theme still applies for this session.
    }
    setDark(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      aria-pressed={dark}
      title={label}
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-lg border transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
        variant === "sidebar"
          ? "border-sidebar-border bg-white/5 text-sidebar-foreground hover:bg-white/10 hover:text-white"
          : "border-border bg-card/70 text-muted-foreground hover:border-primary/30 hover:bg-card hover:text-foreground",
        className
      )}
    >
      {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}
