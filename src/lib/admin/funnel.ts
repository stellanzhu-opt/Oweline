export interface FunnelInput {
  totalVisitors: number;
  totalSignups: number;
  stripeConnectedOrgs: number;
  paidUsers: number;
}

export interface FunnelStage {
  id: "visit" | "signup" | "connect" | "paid";
  label: string;
  value: number;
  /** Conversion from the previous stage, 0-100. */
  rate: number | null;
}

/** Pure funnel aggregation; rates are null when the previous stage is 0. */
export function buildFunnel(input: FunnelInput): {
  stages: FunnelStage[];
  signupRateOfVisitors: number | null;
} {
  const clamp = (n: number) => Math.max(0, n);
  const visitors = clamp(input.totalVisitors);
  const signups = clamp(input.totalSignups);
  const connected = clamp(input.stripeConnectedOrgs);
  const paid = clamp(input.paidUsers);

  const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
  const stages: FunnelStage[] = [
    { id: "visit", label: "visit", value: visitors, rate: null },
    { id: "signup", label: "signup", value: signups, rate: pct(signups, visitors) },
    { id: "connect", label: "connect", value: connected, rate: pct(connected, signups) },
    { id: "paid", label: "paid", value: paid, rate: pct(paid, connected) },
  ];
  return { stages, signupRateOfVisitors: pct(signups, visitors) };
}
