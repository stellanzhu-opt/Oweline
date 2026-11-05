"use client";

import { useEffect } from "react";

const STORAGE_KEY = "cr-theme";

/** Keeps the class on <html> in sync. The inline bootstrap script prevents first-paint flash. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      const dark = stored !== "light";
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
    } catch {
      // Storage can be unavailable in hardened browser contexts; light remains the fallback.
    }
  }, []);

  return <>{children}</>;
}
