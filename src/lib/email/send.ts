import { db } from "@/db";
import { emailOutbox, orgs } from "@/db/schema";
import { eq } from "drizzle-orm";

export interface SendInput {
  orgId: string;
  to: string;
  subject: string;
  html: string;
}

export interface SendResult {
  id: string;
  via: "outbox" | "resend";
}

/**
 * Mock mode: write to local outbox (viewable at /dashboard/outbox).
 * Live mode: send via Resend with the org's Reply-To.
 */
export async function sendEmail(input: SendInput): Promise<SendResult> {
  const [org] = await db.select().from(orgs).where(eq(orgs.id, input.orgId));
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM ?? "ChargeRecover <onboarding@resend.dev>";

  if (process.env.STRIPE_MODE === "live" && apiKey) {
    const { Resend } = await import("resend");
    const resend = new Resend(apiKey);
    const res = await resend.emails.send({
      from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      replyTo: org?.replyToEmail,
    });
    if (res.error) throw new Error(res.error.message);
    return { id: res.data?.id ?? "resend-unknown", via: "resend" };
  }

  const [row] = await db
    .insert(emailOutbox)
    .values({ orgId: input.orgId, toEmail: input.to, subject: input.subject, html: input.html })
    .returning({ id: emailOutbox.id });
  return { id: row!.id, via: "outbox" };
}
