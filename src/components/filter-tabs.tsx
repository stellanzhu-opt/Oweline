import Link from "next/link";
import { cn } from "@/lib/utils";

export type FilterTabItem = {
  value: string;
  label: string;
  count?: number;
};

/**
 * Server-friendly pill filter tabs with optional count badges.
 * Each tab links to `basePath?param=value` (or bare basePath for the first item).
 */
export function FilterTabs({
  items,
  activeValue,
  basePath,
  param = "status",
}: {
  items: FilterTabItem[];
  activeValue: string;
  basePath: string;
  param?: string;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="tablist">
      {items.map((f) => {
        const separator = basePath.includes("?") ? "&" : "?";
        const href = f.value ? `${basePath}${separator}${param}=${encodeURIComponent(f.value)}` : basePath;
        const active = f.value === activeValue;
        return (
          <Link
            key={f.value || "_all"}
            href={href}
            role="tab"
            aria-selected={active}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
              active
                ? "border-info/25 bg-info/10 text-info"
                : "border-border bg-card text-muted-foreground hover:bg-muted"
            )}
          >
            {f.label}
            {typeof f.count === "number" && f.count > 0 && (
              <span
                className={cn(
                  "inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold",
                  active ? "bg-info/20 text-info" : "bg-muted text-muted-foreground"
                )}
              >
                {f.count}
              </span>
            )}
          </Link>
        );
      })}
    </div>
  );
}
