"use client";

import { BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

/* Severity colors mirror --chart-1/2/3 in globals.css (0–30d indigo, 31–60d amber, 61+d red). */
const BUCKET_COLORS = ["#4f46e5", "#f59e0b", "#ef4444"];

export function AgingChart({ data, tooltipLabel = "Overdue" }: { data: { label: string; amount: number }[]; tooltipLabel?: string }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#eef0f3" />
          <XAxis dataKey="label" tick={{ fontSize: 12, fill: "#64748b" }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fontSize: 12, fill: "#64748b" }} axisLine={false} tickLine={false} tickFormatter={(v: number | string) => "$" + Math.round(Number(v) / 100)} />
          <Tooltip
            cursor={{ fill: "rgba(15, 23, 42, 0.04)" }}
            contentStyle={{ background: "#ffffff", border: "1px solid #e5e7eb", borderRadius: 10, fontSize: 13, boxShadow: "0 4px 12px rgba(15,23,42,0.08)" }}
            formatter={(v) => ["$" + (Number(v) / 100).toLocaleString("en-US"), tooltipLabel] as [string, string]}
          />
          <Bar dataKey="amount" radius={[6, 6, 0, 0]} maxBarSize={64}>
            {data.map((_, i) => (
              <Cell key={i} fill={BUCKET_COLORS[i % BUCKET_COLORS.length]} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
