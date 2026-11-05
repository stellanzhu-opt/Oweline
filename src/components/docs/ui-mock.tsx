import type { ReactNode } from "react";

export function BrowserFrame({ url, children }: { url: string; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="flex items-center gap-2 border-b border-border bg-muted/60 px-3 py-2">
        <span className="size-2.5 rounded-full bg-border" />
        <span className="size-2.5 rounded-full bg-border" />
        <span className="size-2.5 rounded-full bg-border" />
        <span className="ml-2 flex-1 truncate rounded-md bg-background px-2 py-1 text-[11px] text-muted-foreground">{url}</span>
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

export function MockPanel({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <div className={"rounded-lg border border-border bg-card " + (className ?? "")}>
      {title ? <div className="border-b border-border px-3 py-2 text-[11px] font-semibold text-muted-foreground">{title}</div> : null}
      <div className="p-3 space-y-2">{children}</div>
    </div>
  );
}

export function MockRow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={"flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs " + (className ?? "")}>{children}</div>
  );
}

export function MockButton({ children, variant }: { children: ReactNode; variant?: "primary" | "ghost" }) {
  const style = variant === "primary" ? "bg-primary text-primary-foreground" : "border border-border text-foreground";
  return <span className={"inline-flex items-center rounded-md px-2.5 py-1 text-[11px] font-medium " + style}>{children}</span>;
}

export function MockField({ label, value }: { label: string; value?: string }) {
  return (
    <div className="space-y-1">
      <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <div className="rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground">{value ?? ""}</div>
    </div>
  );
}

export function MockBadge({ children, tone }: { children: ReactNode; tone?: "ok" | "warn" | "muted" }) {
  const style = tone === "ok" ? "bg-emerald-500/10 text-emerald-600" : tone === "warn" ? "bg-amber-500/10 text-amber-600" : "bg-muted text-muted-foreground";
  return <span className={"inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium " + style}>{children}</span>;
}

export function MockDot({ label, active }: { label: string; active?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[10px] text-muted-foreground">
      <span className={"size-1.5 rounded-full " + (active ? "bg-primary" : "bg-border")} />
      {label}
    </span>
  );
}