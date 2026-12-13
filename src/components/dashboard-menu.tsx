"use client";

import { Menu } from "lucide-react";
import { usePathname } from "next/navigation";

export function DashboardMenu({ label, children }: { label: string; children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <details key={pathname} className="relative lg:hidden">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md border px-3 text-sm font-medium marker:hidden">
        <Menu aria-hidden="true" className="size-4" />
        {label}
      </summary>
      <nav aria-label={label} className="absolute right-0 top-full z-40 mt-2 max-h-[75dvh] w-64 overflow-y-auto rounded-xl border border-sidebar-border bg-sidebar p-2 text-sidebar-foreground shadow-lg">
        {children}
      </nav>
    </details>
  );
}
