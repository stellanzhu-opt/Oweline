import Link from "next/link";
import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cn("relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-primary to-[#c63f1c] text-primary-foreground shadow-lg shadow-primary/20", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="" aria-hidden className="h-full w-full object-contain p-[9%]" draggable={false} />
    </span>
  );
}

export function BrandLogo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <Link href="/" className={cn("group inline-flex items-center gap-2.5", className)} aria-label="Oweline home">
      <BrandMark className="size-9 transition-transform duration-300 group-hover:-rotate-3 group-hover:scale-105" />
      {!compact && <span className="text-[1.05rem] font-bold tracking-[-0.02em] text-foreground">Oweline</span>}
    </Link>
  );
}