"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Bell,
  Check,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  CreditCard,
  FileText,
  Inbox,
  LayoutDashboard,
  Mail,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { cn, formatUsd } from "@/lib/utils";
import type { Lang } from "@/i18n";
import { CADENCES, DEMO_COPY, DEMO_INVOICES, type FailureCategory } from "./data";
import { demoReducer, initialDemoState } from "./demo-reducer";

const SIDEBAR_ICONS = [LayoutDashboard, FileText, BadgeCheck, SlidersHorizontal, Mail, Settings];
const CATEGORY_BADGE: Record<FailureCategory, "warning" | "info" | "danger" | "muted"> = {
  soft: "warning",
  expired: "info",
  hard: "danger",
  invoice_unpaid: "muted",
};

export function DemoWindow({
  lang,
  tabLabels,
  tabNotes,
}: {
  lang: Lang;
  tabLabels: readonly string[];
  tabNotes: readonly string[];
}) {
  const copy = DEMO_COPY[lang];
  const [state, dispatch] = useReducer(demoReducer, initialDemoState);
  const [scale, setScale] = useState(1);
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const resize = () => setScale(Math.min(1, frame.clientWidth / 980));
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!state.toast) return;
    const timer = window.setTimeout(() => dispatch({ type: "CLEAR_TOAST" }), 3200);
    return () => window.clearTimeout(timer);
  }, [state.toast]);

  const selected = DEMO_INVOICES.find((invoice) => invoice.id === state.selectedInvoiceId) ?? DEMO_INVOICES[0];
  const categoryLabel = (category: FailureCategory) => category.replace("_", " ");
  const queue = DEMO_INVOICES.slice(0, 3);
  const recovered = state.recoveredCents;

  function approve(id: string, amountCents: number, email: string) {
    dispatch({
      type: "APPROVE",
      id,
      amountCents,
      email,
      message: copy.queued.replace("{email}", email),
    } as never);
  }

  return (
    <div className="w-full">
      <div className="mb-4 flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-border bg-card/70 p-1.5 shadow-sm backdrop-blur-xl lg:justify-start">
        {tabLabels.map((label, index) => {
          const scenario = (["triage", "cadence", "approval"] as const)[index];
          const active = state.scenario === scenario;
          return (
            <button
              key={scenario}
              type="button"
              onClick={() => dispatch({ type: "SET_SCENARIO", scenario })}
              className={cn(
                "rounded-xl px-4 py-2 text-sm font-semibold transition-all",
                active ? "bg-primary text-primary-foreground shadow-md shadow-primary/15" : "text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              {label}
            </button>
          );
        })}
      </div>
      <p className="mb-3 px-1 text-xs leading-5 text-muted-foreground">{tabNotes[["triage", "cadence", "approval"].indexOf(state.scenario)]}</p>

      <div ref={frameRef} className="relative hidden w-full overflow-hidden rounded-[1.35rem] border border-border bg-card shadow-[0_30px_80px_-28px_rgba(15,23,42,0.45)] lg:block">
        <div style={{ height: 590 * scale }}>
          <div
            className="absolute left-0 top-0 flex h-[590px] w-[980px] origin-top-left flex-col overflow-hidden rounded-[1.35rem] bg-background text-foreground"
            style={{ transform: `scale(${scale})` }}
          >
            <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border bg-muted/65 px-4">
              <span className="size-2.5 rounded-full bg-destructive/70" />
              <span className="size-2.5 rounded-full bg-warning/70" />
              <span className="size-2.5 rounded-full bg-success/70" />
              <span className="ml-3 text-xs font-semibold">Oweline</span>
              <span className="rounded-full border border-warning/25 bg-warning/10 px-2 py-0.5 text-[9px] font-bold tracking-wider text-warning">{copy.demoData}</span>
              <span className="ml-auto text-[10px] text-muted-foreground">⌘K · Demo Co</span>
            </div>
            <div className="flex min-h-0 flex-1">
              <aside className="flex w-52 shrink-0 flex-col bg-sidebar px-3 py-4 text-sidebar-foreground">
                <div className="mb-5 flex items-center gap-2 px-2">
                  <span className="flex size-7 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Sparkles className="size-3.5" /></span>
                  <span className="text-sm font-bold text-white">Oweline</span>
                </div>
                {copy.sidebar.map((item, index) => {
                  const Icon = SIDEBAR_ICONS[index];
                  const active = (state.scenario === "triage" && index === 0) || (state.scenario === "cadence" && index === 3) || (state.scenario === "approval" && index === 2);
                  return (
                    <div key={item} className={cn("mb-1 flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs", active ? "bg-sidebar-active font-semibold text-white" : "text-sidebar-foreground/70")}>
                      <Icon className="size-3.5" />
                      {item}
                      {index === 2 && <span className="ml-auto rounded-full bg-destructive px-1.5 py-0.5 text-[9px] font-bold text-white">3</span>}
                    </div>
                  );
                })}
                <div className="mt-auto rounded-xl border border-sidebar-border bg-white/5 p-3">
                  <p className="text-[10px] font-semibold text-sidebar-foreground">{copy.plan}</p>
                  <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full w-2/3 rounded-full bg-primary" /></div>
                </div>
              </aside>

              <main className="min-w-0 flex-1 overflow-hidden p-5">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-primary">RECOVERY</p>
                    <h3 className="text-lg font-bold tracking-tight">{state.scenario === "triage" ? "Overview" : state.scenario === "cadence" ? copy.cadence : copy.queue}</h3>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-muted-foreground"><Bell className="size-3.5" /> Demo Co</div>
                </div>

                {state.scenario === "triage" && (
                  <div className="animate-fade-slide">
                    <div className="mb-4 grid grid-cols-3 gap-2.5">
                      <MiniStat label="Outstanding" value="$48,250" />
                      <MiniStat label="Overdue" value="$31,400" tone="text-destructive" />
                      <MiniStat label={copy.recovered} value="$12,880" tone="text-success" />
                    </div>
                    <div className="flex gap-3">
                      <div className="min-w-0 flex-1 rounded-xl border border-border bg-card">
                        <div className="grid grid-cols-[1.5fr_.8fr_1.2fr_.7fr_auto] gap-2 border-b border-border px-3 py-2 text-[9px] font-bold uppercase tracking-wide text-muted-foreground">
                          <span>{copy.customer}</span><span>{copy.amount}</span><span>{copy.reason}</span><span>{copy.aging}</span><span />
                        </div>
                        {DEMO_INVOICES.map((invoice) => (
                          <button
                            key={invoice.id}
                            type="button"
                            onClick={() => dispatch({ type: "SELECT_INVOICE", id: invoice.id })}
                            className={cn(
                              "grid w-full grid-cols-[1.5fr_.8fr_1.2fr_.7fr_auto] items-center gap-2 border-b border-border/60 px-3 py-2.5 text-left text-[10px] transition-colors last:border-0 hover:bg-muted/60",
                              state.selectedInvoiceId === invoice.id && "border-l-2 border-l-primary bg-primary/5"
                            )}
                          >
                            <span className="font-semibold">{invoice.customer}</span>
                            <span className="tabular-nums">{formatUsd(invoice.amountCents)}</span>
                            <span><Badge variant={CATEGORY_BADGE[invoice.category]} className="px-1.5 py-0 text-[8px]">{categoryLabel(invoice.category)}</Badge></span>
                            <span className="text-muted-foreground">{invoice.aging}</span>
                            <ChevronRight className="size-3 text-muted-foreground" />
                          </button>
                        ))}
                      </div>
                      <div className="w-60 shrink-0 animate-fade-slide rounded-xl border border-border bg-card p-3.5">
                        <div className="flex items-center justify-between">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{copy.selected}</p>
                          <X className="size-3 text-muted-foreground" />
                        </div>
                        <p className="mt-2 text-sm font-bold">{selected.customer}</p>
                        <p className="mt-0.5 text-[10px] text-muted-foreground">{selected.email}</p>
                        <div className="mt-3 rounded-lg bg-muted p-2.5">
                          <p className="text-[8px] font-semibold uppercase tracking-wide text-muted-foreground">{copy.code}</p>
                          <code className="mt-1 block font-mono text-[10px] text-foreground">{selected.declineCode}</code>
                        </div>
                        <div className="mt-3">
                          <p className="text-[8px] font-semibold uppercase tracking-wide text-muted-foreground">{copy.classified}</p>
                          <Badge variant={CATEGORY_BADGE[selected.category]} className="mt-1">{categoryLabel(selected.category)}</Badge>
                        </div>
                        <p className="mt-3 text-[10px] leading-4 text-muted-foreground">{selected.suggestedAction}</p>
                        <Button
                          size="sm"
                          className="mt-3 h-7 w-full text-[10px]"
                          onClick={() => {
                            dispatch({ type: "SET_CATEGORY", category: selected.category });
                            dispatch({ type: "SET_SCENARIO", scenario: "cadence" });
                          }}
                        >
                          {copy.preview}<ArrowRight className="size-3" />
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {state.scenario === "cadence" && (
                  <div className="animate-fade-slide">
                    <div className="mb-3 flex gap-1.5">
                      {(Object.keys(CADENCES) as FailureCategory[]).map((category) => (
                        <button
                          key={category}
                          type="button"
                          onClick={() => dispatch({ type: "SET_CATEGORY", category })}
                          className={cn("rounded-full border px-2.5 py-1 text-[9px] font-semibold capitalize", state.category === category ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground")}
                        >
                          {categoryLabel(category)}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-[1.05fr_1fr] gap-3">
                      <div className="rounded-xl border border-border bg-card p-4">
                        <div className="mb-3 flex items-center justify-between">
                          <p className="text-xs font-bold">{copy.cadence}</p>
                          <Badge variant="softPrimary">{copy.tones[state.tone]}</Badge>
                        </div>
                        <div className="relative space-y-3 before:absolute before:bottom-3 before:left-[9px] before:top-3 before:w-px before:bg-border">
                          {CADENCES[state.category].map((step, index) => (
                            <div key={step.day} className="relative flex gap-3">
                              <span className={cn("relative z-10 mt-0.5 flex size-[19px] shrink-0 items-center justify-center rounded-full border text-[8px] font-bold", index === 0 ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground")}>{index + 1}</span>
                              <div>
                                <p className="text-[10px] font-bold">{step.day} · {step.title}</p>
                                <p className="mt-0.5 text-[9px] leading-4 text-muted-foreground">{step.body.replace("{invoice}", "INV-2048")}</p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="rounded-xl border border-border bg-card p-4">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-bold">{copy.emailPreview}</p>
                          <div className="flex gap-1">
                            {copy.tones.map((tone, index) => (
                              <button key={tone} type="button" onClick={() => dispatch({ type: "SET_TONE", tone: index })} className={cn("rounded-md px-2 py-1 text-[8px] font-semibold", state.tone === index ? "bg-accent text-accent-foreground" : "text-muted-foreground")}>{tone}</button>
                            ))}
                          </div>
                        </div>
                        <div className="mt-3 rounded-lg border border-border bg-background p-3">
                          <p className="text-[8px] uppercase tracking-wide text-muted-foreground">{copy.subject}</p>
                          <p className="mt-1 text-[11px] font-semibold">Invoice INV-2048 needs attention</p>
                          <div className="my-2 h-px bg-border" />
                          <p className="text-[10px] leading-5 text-muted-foreground">{CADENCES[state.category][2].body.replace("{invoice}", "INV-2048")}</p>
                          <p className="mt-3 text-[10px] text-muted-foreground">— Demo Co Finance</p>
                          <p className="mt-3 text-[8px] text-muted-foreground">Unsubscribe · Reply to this email</p>
                        </div>
                        <Button size="sm" className="mt-3 h-8 w-full text-[10px]" onClick={() => dispatch({ type: "SET_SCENARIO", scenario: "approval" })}>
                          <ShieldCheck className="size-3.5" /> {copy.send}
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {state.scenario === "approval" && (
                  <div className="animate-fade-slide">
                    <div className="mb-3 grid grid-cols-3 gap-2.5">
                      <MiniStat label={copy.recovered} value={formatUsd(recovered)} tone="text-success" />
                      <MiniStat label={copy.awaiting} value={String(queue.filter((invoice) => !state.approvedIds.includes(invoice.id) && !state.skippedIds.includes(invoice.id)).length)} />
                      <MiniStat label={copy.ourFlow} value="38%" />
                    </div>
                    <div className="grid grid-cols-[1.5fr_.8fr] gap-3">
                      <div className="rounded-xl border border-border bg-card p-3">
                        <p className="mb-2 text-xs font-bold">{copy.queue}</p>
                        {queue.map((invoice) => {
                          const done = state.approvedIds.includes(invoice.id);
                          const skipped = state.skippedIds.includes(invoice.id);
                          return (
                            <div key={invoice.id} className={cn("flex items-center gap-2 border-b border-border/60 py-2.5 last:border-0", skipped && "opacity-45")}>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[10px] font-semibold">{invoice.customer}</p>
                                <p className="text-[8px] text-muted-foreground">{formatUsd(invoice.amountCents)} · {categoryLabel(invoice.category)}</p>
                              </div>
                              {done ? <Badge variant="success" className="text-[8px]"><Check className="mr-1 size-2.5" />{copy.sent}</Badge>
                                : skipped ? <Badge variant="muted" className="text-[8px]">{copy.skipped}</Badge>
                                : (
                                  <div className="flex gap-1">
                                    <Button size="sm" className="h-6 px-2 text-[8px]" onClick={() => approve(invoice.id, invoice.amountCents, invoice.email)}>{copy.approve}</Button>
                                    <Button variant="ghost" size="sm" className="h-6 px-2 text-[8px]" onClick={() => dispatch({ type: "SKIP", id: invoice.id, message: copy.noMessage })}>{copy.skip}</Button>
                                  </div>
                                )}
                            </div>
                          );
                        })}
                      </div>
                      <div className="rounded-xl border border-border bg-card p-4">
                        <p className="text-xs font-bold">{copy.attribution}</p>
                        <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-muted">
                          <div className="w-[62%] bg-info" />
                          <div className="w-[38%] bg-primary" />
                        </div>
                        <div className="mt-3 space-y-2 text-[9px]">
                          <div className="flex items-center justify-between"><span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-info" />{copy.stripeAuto}</span><strong>62%</strong></div>
                          <div className="flex items-center justify-between"><span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-primary" />{copy.ourFlow}</span><strong>38%</strong></div>
                        </div>
                        <div className="mt-5 rounded-lg bg-success/10 p-2.5 text-[9px] text-success">
                          <CircleDollarSign className="mb-1 size-3.5" />
                          {lang === "zh" ? "示例按付款前 14 天内是否观察到 Oweline 跟进分组。" : "Sample payments are grouped by Oweline follow-up observed in the preceding 14 days."}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </main>
            </div>
            {state.toast && (
              <div className="absolute bottom-4 right-4 flex max-w-[320px] items-center gap-2 rounded-xl border border-border bg-popover px-3 py-2.5 text-[10px] font-medium text-popover-foreground shadow-xl animate-fade-slide">
                <Check className="size-3.5 text-success" />{state.toast}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-3 lg:hidden">
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-2"><Inbox className="size-4 text-primary" /><p className="font-semibold">{tabLabels[0]}</p></div>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">{tabNotes[0]}</p>
          <div className="mt-4 space-y-2">
            {DEMO_INVOICES.map((invoice) => (
              <div key={invoice.id} className="flex items-center justify-between rounded-xl border border-border bg-background/50 p-3 text-xs">
                <div><p className="font-semibold">{invoice.customer}</p><p className="mt-0.5 text-[11px] text-muted-foreground">{invoice.declineCode}</p></div>
                <Badge variant={CATEGORY_BADGE[invoice.category]}>{categoryLabel(invoice.category)}</Badge>
              </div>
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-border bg-card p-5"><Clock3 className="size-4 text-primary" /><p className="mt-2 font-semibold">{tabLabels[1]}</p><p className="mt-1 text-sm leading-6 text-muted-foreground">{tabNotes[1]}</p></div>
          <div className="rounded-2xl border border-border bg-card p-5"><CreditCard className="size-4 text-primary" /><p className="mt-2 font-semibold">{tabLabels[2]}</p><p className="mt-1 text-sm leading-6 text-muted-foreground">{tabNotes[2]}</p></div>
        </div>
      </div>
    </div>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card p-3">
      <p className="text-[8px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-base font-bold tabular-nums", tone ?? "text-foreground")}>{value}</p>
    </div>
  );
}


