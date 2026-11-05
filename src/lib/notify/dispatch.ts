import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { notificationChannels } from "@/db/schema";
import { sendEmail } from "@/lib/email/send";
import { escapeHtml } from "@/lib/email/templates";
import { isAllowedSlackWebhook } from "./slack";
import { getOrgTier } from "@/lib/plans/plan";
import { BUSINESS_SENDING_DISABLED, businessSendEnabled } from "@/lib/ops-switches";

/**
 * Path B: internal notifications to the paying user (NOT to debtors).
 * Channels are user-configured in Settings; email falls back to the local
 * outbox in mock mode. Telegram uses the Bot API (user must /start the bot).
 */
export interface NotifyResult {
  attempted: number;
  succeeded: number;
  failed: number;
  reason?: string;
}

export async function notifyOrg(
  orgId: string,
  title: string,
  body: string,
  options: { channels?: string[] } = {},
): Promise<NotifyResult> {
  if (!businessSendEnabled()) {
    return { attempted: 0, succeeded: 0, failed: 0, reason: BUSINESS_SENDING_DISABLED };
  }
  let channels: { channel: string; target: string }[] = [];
  try {
    const { tier } = await getOrgTier(orgId);
    if (!tier.features.notifications) {
      return { attempted: 0, succeeded: 0, failed: 0 };
    }
    channels = await db
      .select({ channel: notificationChannels.channel, target: notificationChannels.target })
      .from(notificationChannels)
      .where(and(eq(notificationChannels.orgId, orgId), eq(notificationChannels.enabled, true)));
    if (!tier.slackNotifications) {
      channels = channels.filter((channel) => channel.channel !== "slack");
    }
  } catch {
    return { attempted: 0, succeeded: 0, failed: 0 }; // table not migrated yet
  }
  // Optional channel filter (e.g. the weekly digest emails the owner separately
  // and only pushes the summary to chat channels).
  if (options.channels) {
    const allowed = new Set(options.channels);
    channels = channels.filter((ch) => allowed.has(ch.channel));
  }
  let succeeded = 0;
  let failed = 0;
  for (const ch of channels) {
    try {
      if (ch.channel === "telegram") {
        const token = process.env.TELEGRAM_BOT_TOKEN;
        if (!token) throw new Error("TELEGRAM_BOT_TOKEN is not configured");
        const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: ch.target, text: `${title}\n${body}` }),
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw new Error(`Telegram returned HTTP ${response.status}`);
      } else if (ch.channel === "email") {
        const result = await sendEmail({
          orgId,
          to: ch.target,
          subject: title,
          html: `<p>${escapeHtml(body)}</p>`,
          countAgainstBudget: false,
        });
        if (result.state !== "accepted") {
          throw new Error(`email result was ${result.state}`);
        }
      } else if (ch.channel === "slack") {
        // Target is a Slack incoming webhook; only Slack's own host is allowed.
        if (!isAllowedSlackWebhook(ch.target)) throw new Error("Slack webhook must be https://hooks.slack.com/services/…");
        const response = await fetch(ch.target, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text: `*${title}*\n${body}` }),
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw new Error(`Slack returned HTTP ${response.status}`);
      } else {
        throw new Error(`unsupported notification channel: ${ch.channel}`);
      }
      succeeded++;
    } catch (error) {
      failed++;
      // One failing channel must not break the dunning cycle, but it must be
      // observable in server logs instead of being silently swallowed.
      console.error(`[notify] ${ch.channel} delivery failed for org ${orgId}:`, error);
    }
  }
  return { attempted: channels.length, succeeded, failed };
}
