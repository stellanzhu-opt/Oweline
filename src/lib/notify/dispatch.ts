import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { notificationChannels } from "@/db/schema";
import { sendEmail } from "@/lib/email/send";

/**
 * Path B: internal notifications to the paying user (NOT to debtors).
 * Channels are user-configured in Settings; email falls back to the local
 * outbox in mock mode. Telegram uses the Bot API (user must /start the bot).
 */
export async function notifyOrg(orgId: string, title: string, body: string): Promise<void> {
  let channels: { channel: string; target: string }[] = [];
  try {
    channels = await db
      .select({ channel: notificationChannels.channel, target: notificationChannels.target })
      .from(notificationChannels)
      .where(and(eq(notificationChannels.orgId, orgId), eq(notificationChannels.enabled, true)));
  } catch {
    return; // table not migrated yet
  }
  for (const ch of channels) {
    try {
      if (ch.channel === "telegram") {
        const token = process.env.TELEGRAM_BOT_TOKEN;
        if (!token) continue;
        await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: ch.target, text: `${title}\n${body}` }),
        });
      } else if (ch.channel === "email") {
        await sendEmail({ orgId, to: ch.target, subject: title, html: `<p>${body}</p>` });
      }
    } catch {
      // one failing channel must not break the dunning cycle
    }
  }
}
