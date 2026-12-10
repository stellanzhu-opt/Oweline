"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, getReadyDb } from "@/db";
import { orgs, receivableAlerts } from "@/db/schema";
import { requireLegalAcceptance } from "@/lib/security/authz";
import { checkOrgAccess } from "@/lib/plans/entitlements";

const categories = ["task", "promise", "aging", "payment", "operations"];
const channels = ["email", "telegram", "slack"];

export async function saveAlertPreferences(data: FormData) {
  await getReadyDb();
  const { user } = await requireLegalAcceptance();
  const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.ownerUserId, user.id)).limit(1);
  if (!org || !(await checkOrgAccess(org.id, "notify")).allowed) return;
  const raw = String(data.get("agingDays") ?? "");
  if (!/^\d{1,3}(?:\s*,\s*\d{1,3}){0,7}$/.test(raw)) return;
  const agingDays = [...new Set(raw.split(",").map(Number))].sort((a, b) => a - b);
  if (agingDays.some((day) => day < 1 || day > 365)) return;
  const enabled = categories.filter((category) => data.has(category));
  await db.update(orgs).set({ receivableAlertPreferences: {
    categories: enabled, agingDays,
    channels: Object.fromEntries(enabled.map((category) => [
      category, channels.filter((channel) => data.has(`${category}:${channel}`)),
    ])),
  } }).where(eq(orgs.id, org.id));
  revalidatePath("/dashboard/notifications");
}

export async function readAlert(data: FormData) {
  await getReadyDb();
  const { user } = await requireLegalAcceptance();
  const id = String(data.get("id") ?? "");
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) return;
  const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.ownerUserId, user.id)).limit(1);
  if (!org) return;
  await db.update(receivableAlerts).set({ readAt: new Date() })
    .where(and(eq(receivableAlerts.id, id), eq(receivableAlerts.orgId, org.id)));
  revalidatePath("/dashboard/notifications");
}
