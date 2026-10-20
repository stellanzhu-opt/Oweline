"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq, and } from "drizzle-orm";
import { db, getReadyDb } from "@/db";
import { auth, signIn, signOut, DEMO_EMAIL, DEMO_PASSWORD } from "@/auth";
import { orgs, stripeConnections, dunningRules, plansBilling, customers, invoices, dunningEvents, notificationChannels } from "@/db/schema";
import { getProvider } from "@/lib/stripe/provider";
import { simulateConnect, simulateDisconnect, buildSimulatedEvent } from "@/lib/stripe/mock";
import { handleStripeEvent } from "@/lib/stripe/events";
import { runDunningCycle, approveAndSend, skipEvent } from "@/lib/dunning/engine";
import { runHealthCheck } from "@/lib/audit";
import { getStripeMode } from "@/lib/stripe/provider";

export async function signInDemoAction() {
  await getReadyDb();
  await signIn("credentials", { email: DEMO_EMAIL, password: DEMO_PASSWORD, redirectTo: "/dashboard" });
}

export async function signOutAction() {
  await signOut({ redirectTo: "/" });
}

async function requireDemoOrg() {
  const session = await auth();
  if (!session) redirect("/login");
  const [org] = await db.select().from(orgs).limit(1);
  if (!org) redirect("/login");
  return org;
}

export async function simulateConnectAction() {
  const org = await requireDemoOrg();
  await simulateConnect(org.id);
  revalidatePath("/dashboard/settings");
  revalidatePath("/dashboard");
}

export async function disconnectAction() {
  const org = await requireDemoOrg();
  await simulateDisconnect(org.id);
  revalidatePath("/dashboard/settings");
}

export async function runReconcileAction() {
  const org = await requireDemoOrg();
  const [conn] = await db.select().from(stripeConnections).where(eq(stripeConnections.orgId, org.id)).limit(1);
  if (conn?.status === "active") {
    const provider = await getProvider();
    await provider.reconcile(conn.id);
  }
  revalidatePath("/dashboard");
}

export async function simulateEventAction(formData: FormData) {
  await requireDemoOrg();
  const kind = (formData.get("kind") as "payment_failed" | "invoice_paid") ?? "payment_failed";
  const event = await buildSimulatedEvent(kind);
  if (event) await handleStripeEvent(event);
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/invoices");
  revalidatePath("/dashboard/approvals");
}

export async function runDunningNowAction() {
  await requireDemoOrg();
  await runDunningCycle();
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/approvals");
  revalidatePath("/dashboard/outbox");
}

export async function approveEventAction(formData: FormData) {
  await requireDemoOrg();
  const id = formData.get("eventId") as string;
  await approveAndSend(id);
  revalidatePath("/dashboard/approvals");
  revalidatePath("/dashboard/outbox");
}

export async function skipEventAction(formData: FormData) {
  await requireDemoOrg();
  const id = formData.get("eventId") as string;
  await skipEvent(id);
  revalidatePath("/dashboard/approvals");
}

export async function saveRulesAction(formData: FormData) {
  const org = await requireDemoOrg();
  const rules = await db.select().from(dunningRules).where(eq(dunningRules.orgId, org.id));
  for (const r of rules) {
    const p = (s: string) => formData.get(`rule_${r.id}_${s}`);
    const enabled = formData.get(`rule_${r.id}_enabled`) === "on";
    const requireApproval = formData.get(`rule_${r.id}_requireApproval`) === "on";
    const tone = String(p("tone") ?? r.tone);
    const recipients = String(p("recipients") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    await db
      .update(dunningRules)
      .set({ enabled, requireApproval, tone, recipients: recipients.length ? recipients : ["billing"] })
      .where(eq(dunningRules.id, r.id));
  }
  revalidatePath("/dashboard/rules");
}

export async function holdEventAction(formData: FormData) {
  const eventId = String(formData.get("eventId") ?? "");
  const [ev] = await db.select().from(dunningEvents).where(eq(dunningEvents.id, eventId)).limit(1);
  if (!ev) return;
  await db.update(invoices).set({ promisedPaymentDate: new Date(Date.now() + 7 * 86_400_000) }).where(eq(invoices.id, ev.invoiceId));
  await db.update(dunningEvents).set({ status: "paused" }).where(eq(dunningEvents.id, eventId));
  revalidatePath("/dashboard/approvals");
}

export async function saveNotificationAction(formData: FormData) {
  const org = await requireDemoOrg();
  const channel = String(formData.get("channel") ?? "email");
  const target = String(formData.get("target") ?? "").trim();
  if (!target) return;
  await db.insert(notificationChannels).values({ orgId: org.id, channel, target, enabled: true });
  revalidatePath("/dashboard/settings");
}

export async function toggleAutoApproveAction(formData: FormData) {
  const org = await requireDemoOrg();
  const category = String(formData.get("category") ?? "");
  const enable = String(formData.get("enable")) === "1";
  await db.update(dunningRules).set({ requireApproval: !enable }).where(and(eq(dunningRules.orgId, org.id), eq(dunningRules.category, category as "soft" | "expired" | "hard" | "invoice_unpaid")));
  revalidatePath("/dashboard/rules");
}
export async function saveOrgAction(formData: FormData) {
  const org = await requireDemoOrg();
  const brandName = String(formData.get("brandName") ?? org.brandName).trim() || org.brandName;
  const replyToEmail = String(formData.get("replyToEmail") ?? org.replyToEmail).trim() || org.replyToEmail;
  await db.update(orgs).set({ brandName, replyToEmail }).where(eq(orgs.id, org.id));
  revalidatePath("/dashboard/settings");
}

export async function runAuditAction() {
  await getReadyDb();
  const [org] = await db.select().from(orgs).limit(1);
  if (!org) redirect("/login");
  const token = await runHealthCheck(org.id);
  redirect(`/audit/report/${token}`);
}

export async function subscribeAction(formData: FormData) {
  const session = await auth();
  if (!session) redirect("/login");
  const plan = String(formData.get("plan") ?? "starter");
  if (getStripeMode() === "live") {
    const priceEnv: Record<string, string | undefined> = {
      starter: "STRIPE_PRICE_STARTER",
      growth: "STRIPE_PRICE_GROWTH",
      scale: "STRIPE_PRICE_SCALE",
    };
    const priceId = process.env[priceEnv[plan] ?? ""];
    if (!priceId) redirect("/dashboard/billing?error=missing_price_env");
    const { getStripe } = await import("@/lib/stripe/live");
    const checkout = await getStripe().checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId!, quantity: 1 }],
      subscription_data: { metadata: { userId: session.user!.id! } },
      success_url: process.env.NEXT_PUBLIC_APP_URL + "/dashboard/billing?success=1",
      cancel_url: process.env.NEXT_PUBLIC_APP_URL + "/dashboard/billing?canceled=1",
      client_reference_id: session.user!.id!,
    });
    if (checkout.url) redirect(checkout.url);
    return;
  }
  // Mock subscribe
  await db.delete(plansBilling).where(eq(plansBilling.userId, session.user!.id!));
  await db.insert(plansBilling).values({
    userId: session.user!.id!,
    plan,
    status: "active",
    currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
  });
  revalidatePath("/dashboard/billing");
  redirect("/dashboard/billing?success=1");
}

/** Dev helper: mark one overdue open invoice as paid to demo the recovery attribution flow. */
export async function simulateRecoveryAction() {
  await requireDemoOrg();
  const rows = await db
    .select({ inv: invoices, cust: customers })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(eq(invoices.status, "open"))
    .limit(20);
  const overdue = rows.filter((r) => r.inv.dueDate.getTime() < Date.now());
  if (overdue.length > 0) {
    const target = overdue[0];
    await handleStripeEvent({
      id: `evt_sim_paid_${Date.now()}`,
      type: "invoice.paid",
      account: "acct_1DemoMerchant",
      data: { object: { id: target.inv.stripeInvoiceId, customer: target.cust.stripeCustomerId, amount_paid: target.inv.amountDue } },
    });
  }
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/invoices");
}





