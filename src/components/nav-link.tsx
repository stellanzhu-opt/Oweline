"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function NavLink({
  href, icon, children,
}: {
  href: string; icon?: React.ReactNode; children: React.ReactNode;
}) {
  const pathname = usePathname();
  const exact = href === "/dashboard" || href === "/dashboard/settings";
  const active = pathname === href || (!exact && pathname.startsWith(`${href}/`));
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors lg:min-h-0",
        active
          ? "bg-sidebar-active text-sidebar-primary-foreground"
          : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
      )}
    >
      {active && <span className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-sidebar-primary" />}
      <span className="[&_svg]:size-4">{icon}</span>
      {children}
    </Link>
  );
}
