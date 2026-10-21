"use client";

import { BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

/* Severity colors map to --chart-1/2/3: 0–30d indigo, 31–60d amber, 61+d red. */
const BUCKET_COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)"];

export function AgingChart({ data, tooltipLabel = "Overdue" }: { data: { label: string; amount: number }[]; tooltipLabel?: string }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="label" tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 12, fill: "hsl(var(--muted-foreground))" }} axisLine={false} tickLine={false} tickFormatter={(v: number | string) => "$" + Math.round(Number(v) / 100)} />
          <Tooltip
            cursor={{ fill: "hsl(var(--muted) / 0.55)" }}
            contentStyle={{
              background: "hsl(var(--popover))",
              color: "hsl(var(--popover-foreground))",
              border: "1px solid hsl(var(--border))",
              borderRadius: 12,
              fontSize: 13,
              boxShadow: "0 8px 24px hsl(var(--foreground) / 0.08)",
            }}
            formatter={(v) => ["$" + (Number(v) / 100).toLocaleString("en-US"), tooltipLabel] as [string, string]}
          />
          <Bar dataKey="amount" radius={[8, 8, 0, 0]} maxBarSize={64}>
            {data.map((_, i) => (
              <Cell key={i} fill={BUCKET_COLORS[i % BUCKET_COLORS.length]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
