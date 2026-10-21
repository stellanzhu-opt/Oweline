import Link from "next/link";
import { Zap } from "lucide-react";
import { cn } from "@/lib/utils";

export function BrandLogo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <Link href="/" className={cn("group inline-flex items-center gap-2.5", className)} aria-label="ChargeRecover home">
      <span className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-primary to-[#c63f1c] text-primary-foreground shadow-lg shadow-primary/20 transition-transform duration-300 group-hover:-rotate-3 group-hover:scale-105">
        <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-white/50" />
        <Zap className="relative size-4.5" strokeWidth={2.4} />
      </span>
      {!compact && <span className="text-[1.05rem] font-bold tracking-[-0.02em] text-foreground">ChargeRecover</span>}
    </Link>
  );
}
