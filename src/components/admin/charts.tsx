"use client";

import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
} from "recharts";

const PRIMARY = "hsl(14 76% 43%)";
const SECONDARY = "hsl(215 90% 52%)";
const MUTED = "hsl(215 15% 55%)";
const PIE_COLORS = ["hsl(14 76% 43%)", "hsl(215 90% 52%)", "hsl(160 65% 45%)", "hsl(38 92% 50%)", "hsl(280 65% 60%)", "hsl(190 80% 40%)", "hsl(330 70% 55%)", "hsl(255 60% 58%)", "hsl(215 12% 62%)"];

export interface DailyPoint { date: string; visits: number; signups: number }
export interface SlicePoint { name: string; value: number }

export function TrendChart({ data, labels }: { data: DailyPoint[]; labels: { visits: string; signups: string } }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(215 15% 88%)" className="[.dark_&]:opacity-20" />
          <XAxis dataKey="date" tick={{ fontSize: 11, fill: MUTED }} tickFormatter={(v: string) => v.slice(5)} />
          <YAxis tick={{ fontSize: 11, fill: MUTED }} allowDecimals={false} />
          <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, border: "1px solid hsl(215 15% 88%)", background: "var(--card)" }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Line type="monotone" dataKey="visits" name={labels.visits} stroke={PRIMARY} strokeWidth={2} dot={false} />
          <Line type="monotone" dataKey="signups" name={labels.signups} stroke={SECONDARY} strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CountryPie({ data }: { data: SlicePoint[] }) {
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="45%" outerRadius="78%" paddingAngle={2} strokeWidth={1}>
            {data.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
          </Pie>
          <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, background: "var(--card)" }} />
          <Legend wrapperStyle={{ fontSize: 11 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

export function SourceBars({ data, color = PRIMARY }: { data: SlicePoint[]; color?: string }) {
  return (
    <div className="h-56 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(215 15% 88%)" />
          <XAxis dataKey="name" tick={{ fontSize: 11, fill: MUTED }} />
          <YAxis tick={{ fontSize: 11, fill: MUTED }} allowDecimals={false} />
          <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8, background: "var(--card)" }} />
          <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} maxBarSize={44} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
