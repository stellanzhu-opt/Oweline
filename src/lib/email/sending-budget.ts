import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import type { DbExecutor } from '@/db/executor';
import { emailBudgetRecipients, emailSendingBudgets, emailSendingGrants } from "@/db/schema";
import { proratedMonthlyIncrement } from "@/lib/billing/proration";
import { normalizeEmail } from "@/lib/security/identity";
import { rowsOf } from "@/lib/db-result";

export interface SendingBudgetLimits {
  monthly: number;
  daily: number;
  trialTotal: number | null;
  trialUniqueRecipients: number | null;
}

export function sendingBudgetLimits(
  tierId: "starter" | "growth" | "scale" | "trial" | "read_only",
): SendingBudgetLimits | null {
  if (tierId === "starter") {
    return { monthly: 1_000, daily: 100, trialTotal: null, trialUniqueRecipients: null };
  }
  if (tierId === "growth") {
    return { monthly: 5_000, daily: 500, trialTotal: null, trialUniqueRecipients: null };
  }
  if (tierId === "scale") {
    return { monthly: 20_000, daily: 2_000, trialTotal: null, trialUniqueRecipients: null };
  }
  if (tierId === "trial") {
    return { monthly: 5_000, daily: 500, trialTotal: null, trialUniqueRecipients: null };
  }
  return null;
}
export type SendingBudgetReservation =
  | {
      ok: true;
      reservation: {
        limits: SendingBudgetLimits;
        recipient: string;
        newTrialRecipient: boolean;
        monthlyPeriod: string;
        dailyPeriod: string;
      } | null;
    }
  | { ok: false; reason: "monthly_limit" | "daily_limit" | "trial_limit" | "trial_recipient_limit" };

function periodKeys(now = new Date()) {
  const iso = now.toISOString();
  return { monthly: iso.slice(0, 7), daily: iso.slice(0, 10) };
}

export async function reserveSendingBudget(input: {
  orgId: string;
  tierId: "starter" | "growth" | "scale" | "trial" | "read_only";
  recipient: string;
  now?: Date;
}): Promise<SendingBudgetReservation> {
  const limits = sendingBudgetLimits(input.tierId);
  if (!limits) return { ok: false, reason: "monthly_limit" };
  const recipient = normalizeEmail(input.recipient);
  const now = input.now ?? new Date();
  const periods = periodKeys(now);

  return db.transaction(async (tx) => {
    await tx.insert(emailSendingBudgets).values({
      orgId: input.orgId,
      monthlyPeriod: periods.monthly,
      dailyPeriod: periods.daily,
    }).onConflictDoNothing();

    const locked = await tx.execute(sql`
      select * from email_sending_budgets
      where org_id = ${input.orgId}
      for update
    `);
    const row = rowsOf(locked)[0] as {
      monthly_period: string;
      monthly_used: number;
      daily_period: string;
      daily_used: number;
      trial_total_used: number;
      trial_unique_recipients: number;
      granted_monthly: number | null;
      granted_daily: number | null;
      granted_tier: string | null;
    };
    const monthlyUsed = row.monthly_period === periods.monthly ? Number(row.monthly_used) : 0;
    const dailyUsed = row.daily_period === periods.daily ? Number(row.daily_used) : 0;
    // The granted allowance is what this window may actually send. A stored
    // grant wins; a new window (month or day rolled over) falls back to the
    // tier limit, so an upgrade never survives into the next month.
    const sameTier = row.granted_tier === input.tierId;
    const grantedMonthly = sameTier && row.monthly_period === periods.monthly
      ? (row.granted_monthly === null || row.granted_monthly === undefined ? limits.monthly : Number(row.granted_monthly))
      : limits.monthly;
    const grantedDaily = sameTier && row.daily_period === periods.daily
      ? (row.granted_daily === null || row.granted_daily === undefined ? limits.daily : Number(row.granted_daily))
      : limits.daily;
    const trialUnique = Number(row.trial_unique_recipients);
    const trialTotal = Number(row.trial_total_used);

    if (monthlyUsed >= grantedMonthly) return { ok: false as const, reason: "monthly_limit" as const };
    if (dailyUsed >= grantedDaily) return { ok: false as const, reason: "daily_limit" as const };
    if (limits.trialTotal !== null && trialTotal >= limits.trialTotal) {
      return { ok: false as const, reason: "trial_limit" as const };
    }

    let newTrialRecipient = false;
    if (limits.trialUniqueRecipients !== null) {
      const inserted = await tx.insert(emailBudgetRecipients).values({
        orgId: input.orgId,
        emailNorm: recipient,
      }).onConflictDoNothing().returning({ emailNorm: emailBudgetRecipients.emailNorm });
      newTrialRecipient = inserted.length > 0;
      if (newTrialRecipient && trialUnique >= limits.trialUniqueRecipients) {
        await tx.delete(emailBudgetRecipients).where(sql`
          ${emailBudgetRecipients.orgId} = ${input.orgId}
          and ${emailBudgetRecipients.emailNorm} = ${recipient}
        `);
        return { ok: false as const, reason: "trial_recipient_limit" as const };
      }
    }

    await tx.update(emailSendingBudgets).set({
      monthlyPeriod: periods.monthly,
      monthlyUsed: monthlyUsed + 1,
      dailyPeriod: periods.daily,
      dailyUsed: dailyUsed + 1,
      grantedMonthly,
      grantedDaily,
      grantedTier: input.tierId,
      trialTotalUsed: limits.trialTotal !== null ? trialTotal + 1 : Number(row.trial_total_used),
      trialUniqueRecipients: newTrialRecipient ? trialUnique + 1 : trialUnique,
      updatedAt: now,
    }).where(sql`${emailSendingBudgets.orgId} = ${input.orgId}`);

    return {
      ok: true as const,
      reservation: {
        limits: { ...limits, monthly: grantedMonthly, daily: grantedDaily },
        recipient,
        newTrialRecipient,
        monthlyPeriod: periods.monthly,
        dailyPeriod: periods.daily,
      },
    };
  });
}

export async function releaseSendingBudget(input: {
  orgId: string;
  reservation: {
    limits: SendingBudgetLimits;
    recipient: string;
    newTrialRecipient: boolean;
    monthlyPeriod: string;
    dailyPeriod: string;
  };
}): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.update(emailSendingBudgets).set({
      monthlyUsed: sql`case
        when ${emailSendingBudgets.monthlyPeriod} = ${input.reservation.monthlyPeriod}
          then greatest(0, ${emailSendingBudgets.monthlyUsed} - 1)
        else ${emailSendingBudgets.monthlyUsed}
      end`,
      dailyUsed: sql`case
        when ${emailSendingBudgets.dailyPeriod} = ${input.reservation.dailyPeriod}
          then greatest(0, ${emailSendingBudgets.dailyUsed} - 1)
        else ${emailSendingBudgets.dailyUsed}
      end`,
      trialTotalUsed: input.reservation.limits.trialTotal !== null
        ? sql`greatest(0, ${emailSendingBudgets.trialTotalUsed} - 1)`
        : sql`${emailSendingBudgets.trialTotalUsed}`,
      trialUniqueRecipients: input.reservation.newTrialRecipient
        ? sql`greatest(0, ${emailSendingBudgets.trialUniqueRecipients} - 1)`
        : sql`${emailSendingBudgets.trialUniqueRecipients}`,
      updatedAt: new Date(),
    }).where(sql`${emailSendingBudgets.orgId} = ${input.orgId}`);
    if (input.reservation.newTrialRecipient) {
      await tx.delete(emailBudgetRecipients).where(sql`
        ${emailBudgetRecipients.orgId} = ${input.orgId}
        and ${emailBudgetRecipients.emailNorm} = ${input.reservation.recipient}
      `);
    }
  });
}

export type SendingGrantKind = "tier_start" | "upgrade_prorated" | "trial" | "manual";

/**
 * The grant decision, kept pure so it can be tested without a database.
 *
 * - tier_start: a new window starts, so the allowance is the tier limit.
 * - trial: a trial converts to a paid plan. The trial allowance is kept, so
 *   the customer never loses the room they already had this month.
 * - upgrade_prorated: a paid upgrade mid-month. The extra allowance is
 *   proportional to the time left in the UTC month, so an upgrade one hour
 *   before month end cannot hand out a full month of quota.
 * - manual: an operator grant, never lower than the current allowance.
 */
export function sendingGrantDecision(input: {
  kind: SendingGrantKind;
  currentMonthly: number;
  currentDaily: number;
  tierLimits: { monthly: number; daily: number };
  fromTierMonthlyLimit: number | null;
  now: Date;
}): { monthly: number; daily: number; granted: number } {
  const { tierLimits } = input;
  if (input.kind === "trial" || input.kind === "manual") {
    const monthly = Math.max(input.currentMonthly, tierLimits.monthly);
    return { monthly, daily: tierLimits.daily, granted: monthly - input.currentMonthly };
  }
  if (input.kind === "upgrade_prorated") {
    const oldLimit = input.fromTierMonthlyLimit ?? input.currentMonthly;
    const increment = proratedMonthlyIncrement(oldLimit, tierLimits.monthly, input.now);
    return {
      monthly: input.currentMonthly + increment,
      daily: tierLimits.daily,
      granted: increment,
    };
  }
  // tier_start and downgrade both start the window from the tier limit.
  return { monthly: tierLimits.monthly, daily: tierLimits.daily, granted: tierLimits.monthly - input.currentMonthly };
}


export interface GrantResult {
  monthly: number;
  daily: number;
  granted: number;
}

/**
 * Grants the sending allowance for the current window.
 *
 * - tier_start: the window starts, so the allowance is the tier limit.
 * - trial: a trial converts to a paid plan. The trial allowance is kept, so
 *   the customer never loses the room they already had this month.
 * - upgrade_prorated: a paid upgrade mid-month. The extra allowance is
 *   proportional to the time left in the UTC month, so an upgrade one hour
 *   before month end cannot hand out a full month of quota.
 * - downgrade: the allowance drops to the lower tier limit.
 */
export async function grantSendingBudget(input: {
  orgId: string;
  kind: SendingGrantKind;
  tierId: "starter" | "growth" | "scale" | "trial" | "read_only";
  /** The tier before the change, for a prorated upgrade. */
  fromTierId?: "starter" | "growth" | "scale" | "trial" | "read_only" | null;
  reference?: string | null;
  now?: Date;
}, executor?: DbExecutor): Promise<GrantResult> {
  if (!executor) return db.transaction((tx) => grantSendingBudget(input, tx));
  const limits = sendingBudgetLimits(input.tierId);
  if (!limits) return { monthly: 0, daily: 0, granted: 0 };
  const now = input.now ?? new Date();
  const periods = periodKeys(now);

  const tx = executor;
    await tx.insert(emailSendingBudgets).values({
      orgId: input.orgId,
      monthlyPeriod: periods.monthly,
      dailyPeriod: periods.daily,
    }).onConflictDoNothing();

    const locked = await tx.execute(sql`
      select * from email_sending_budgets
      where org_id = ${input.orgId}
      for update
    `);
    const row = rowsOf(locked)[0] as {
      monthly_period: string;
      daily_period: string;
      monthly_used: number;
      daily_used: number;
      granted_monthly: number | null;
      granted_daily: number | null;
    };
    const sameMonth = row.monthly_period === periods.monthly;
    const sameDay = row.daily_period === periods.daily;
    const currentMonthly = sameMonth && row.granted_monthly !== null ? Number(row.granted_monthly)
      : input.kind === 'trial' ? sendingBudgetLimits('trial')!.monthly : limits.monthly;
    const currentDaily = sameDay && row.granted_daily !== null ? Number(row.granted_daily) : limits.daily;

    // The counter lock serializes both event replays and distinct delivery ids.
    if (input.reference) {
      const [previous] = await tx.select({ id: emailSendingGrants.id }).from(emailSendingGrants).where(and(
        eq(emailSendingGrants.orgId, input.orgId), eq(emailSendingGrants.source, input.kind),
        eq(emailSendingGrants.reference, input.reference), eq(emailSendingGrants.counter, 'monthly'),
      )).limit(1);
      if (previous) return { monthly: currentMonthly, daily: currentDaily, granted: 0 };
    }

    const decision = sendingGrantDecision({
      kind: input.kind,
      currentMonthly,
      currentDaily,
      tierLimits: { monthly: limits.monthly, daily: limits.daily },
      fromTierMonthlyLimit: input.fromTierId ? sendingBudgetLimits(input.fromTierId)?.monthly ?? null : null,
      now,
    });
    const monthly = decision.monthly;
    const daily = decision.daily;
    const granted = decision.granted;

    await tx.update(emailSendingBudgets).set({
      monthlyPeriod: periods.monthly,
      dailyPeriod: periods.daily,
      monthlyUsed: sameMonth ? Number(row.monthly_used) : 0,
      dailyUsed: sameDay ? Number(row.daily_used) : 0,
      grantedMonthly: monthly,
      grantedDaily: daily,
      grantedTier: input.tierId,
      grantedReason: input.kind,
      grantedAt: now,
      updatedAt: now,
    }).where(sql`email_sending_budgets.org_id = ${input.orgId}`);

    if (granted !== 0 || input.kind === "tier_start" || input.reference) {
      await tx.insert(emailSendingGrants).values({
        orgId: input.orgId,
        counter: "monthly",
        granted,
        source: input.kind,
        reference: input.reference ?? null,
      });
    }
    return { monthly, daily, granted };
}
