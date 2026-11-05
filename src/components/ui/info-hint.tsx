import { Info } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Server-friendly CSS-only tooltip (no JS).
 * Renders a small info icon that shows explanatory text on hover / focus.
 */
export function InfoHint({ text, className }: { text: string; className?: string }) {
  return (
    <span className={cn("group relative inline-flex shrink-0 items-center align-middle", className)}>
      <Info
        className="size-3.5 cursor-help text-muted-foreground/60 transition-colors group-hover:text-muted-foreground"
        aria-hidden
      />
      <span
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-1.5 w-56 -translate-x-1/2 rounded-lg border border-border bg-popover px-3 py-2 text-xs leading-5 text-popover-foreground opacity-0 shadow-lg transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100"
      >
        {text}
      </span>
      <span className="sr-only">{text}</span>
    </span>
  );
}
