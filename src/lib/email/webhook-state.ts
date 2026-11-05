export const RESEND_STATUS_RANK: Record<string, number> = {
  queued: 0,
  sending: 1,
  sent: 2,
  delivery_delayed: 3,
  failed: 4,
  unknown: 4,
  delivered: 5,
  bounced: 5,
  complained: 6,
};

export function isHardBounce(input: {
  status: string;
  bounceType?: string | null;
}): boolean {
  return input.status === "bounced" && /permanent|hard/i.test(input.bounceType ?? "");
}

export function isSoftBounce(input: {
  status: string;
  bounceType?: string | null;
}): boolean {
  return input.status === "bounced" && /transient|soft|temporary/i.test(input.bounceType ?? "");
}

export function shouldAdvanceDeliveryStatus(current: string, next: string): boolean {
  if (current === "complained") return false;
  if (next === "complained") return true;
  if (current === "delivered" && next === "bounced") return false;
  if (current === "bounced" && next === "delivered") return false;
  return (RESEND_STATUS_RANK[next] ?? 0) > (RESEND_STATUS_RANK[current] ?? 0);
}