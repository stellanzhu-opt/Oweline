"use client";

import dynamic from "next/dynamic";

export const DemoWindowLazy = dynamic(
  () => import("./demo-window").then((module) => module.DemoWindow),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[520px] items-center justify-center rounded-3xl border border-border bg-card">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span className="size-2 animate-pulse rounded-full bg-primary" />
          Loading interactive demo…
        </div>
      </div>
    ),
  }
);
