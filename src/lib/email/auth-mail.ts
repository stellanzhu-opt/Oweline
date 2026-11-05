import { consumeRateLimit } from "@/lib/security/rate-limit";
import { sendSystemEmail } from "./system-mail";

const DAY_MS = 86_400_000;

export function authMailDailyBudget(env: Record<string, string | undefined> = process.env): number {
  const raw = Number(env.AUTH_MAIL_DAILY_BUDGET ?? "");
  if (Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  return env.NODE_ENV === "production" ? 0 : 100;
}

/**
 * Global authentication-email budget. Protects the Resend quota from being
 * drained by a registration flood: with no budget left we refuse the request
 * instead of sending and silently starving real users later.
 */
export async function consumeAuthMailBudget(now = new Date()): Promise<boolean> {
  const budget = authMailDailyBudget();
  if (budget <= 0) return process.env.NODE_ENV !== "production";
  const day = now.toISOString().slice(0, 10);
  const msLeftInDay = DAY_MS - (now.getTime() % DAY_MS);
  const result = await consumeRateLimit(
    "auth-mail:global",
    day,
    { limit: budget, windowMs: msLeftInDay },
    { failClosed: true },
  );
  return result.allowed;
}

export async function sendAuthEmail(input: {
  userId?: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
  template: string;
}): Promise<void> {
  await sendSystemEmail({ ...input, channel: "auth" });
}
