"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { confirmManualReminder, createCopilotDraft } from "@/lib/dunning/manual-send";
import { copilotDraftsEnabled } from "@/lib/copilot/rollout";
import { requireOrg } from "@/lib/org";
import { recordReceivablesEvent } from "@/lib/receivables-telemetry";
import { checkOrgAccess } from "@/lib/plans/entitlements";
import { requireLegalAcceptance, requireRecentStepUp, requireVerifiedUser } from "@/lib/security/authz";

const confirmationSchema = z.object({
  eventId: z.uuid(),
  recipient: z.email().max(254),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  draftVersionId: z.uuid().optional(),
  sentExternally: z.literal("on"),
});

export async function confirmManualReminderAction(formData: FormData) {
  await requireRecentStepUp();
  const current = await requireVerifiedUser();
  const { org } = await requireOrg();
  const access = await checkOrgAccess(org.id, "approve");
  if (!access.allowed || access.tier.maxRecipientsPerEmail < 1) {
    redirect("/dashboard/approvals?manual=not_eligible");
  }
  const parsed = confirmationSchema.safeParse({
    eventId: formData.get("eventId"), recipient: formData.get("recipient"),
    fingerprint: formData.get("fingerprint"), sentExternally: formData.get("sentExternally"),
    draftVersionId: formData.get("draftVersionId") || undefined,
  });
  if (!parsed.success) redirect("/dashboard/approvals?manual=not_eligible");
  const result = await confirmManualReminder({ ...parsed.data, orgId: org.id, actorId: current.user.id });
  if (result === "confirmed") {
    await recordReceivablesEvent({ event: "followup_approved", orgId: org.id, dedupeKey: "first" });
  }
  revalidatePath("/dashboard/approvals");
  revalidatePath("/dashboard/outbox");
  redirect(`/dashboard/approvals?manual=${result}`);
}

const generationSchema = z.object({
  eventId: z.uuid(),
  tone: z.enum(["friendly", "formal", "concise"]),
  locale: z.enum(["en", "zh"]),
});

export async function createCopilotDraftAction(formData: FormData) {
  const current = await requireLegalAcceptance();
  const { org } = await requireOrg();
  const access = await checkOrgAccess(org.id, "approve");
  const parsed = generationSchema.safeParse(Object.fromEntries(formData));
  if (!access.allowed || access.tier.maxRecipientsPerEmail < 1 || !copilotDraftsEnabled(org.id) || !parsed.success) {
    redirect("/dashboard/approvals?manual=not_eligible");
  }
  const id = await createCopilotDraft({ ...parsed.data, orgId: org.id, actorId: current.user.id });
  revalidatePath("/dashboard/approvals");
  redirect(id ? `/dashboard/approvals?copilotDraft=${id}#reminder-${parsed.data.eventId}` : "/dashboard/approvals?manual=not_eligible");
}
