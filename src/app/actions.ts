"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq, and, desc, inArray, sql } from "drizzle-orm";
import { db, getReadyDb } from "@/db";
import { auth, signIn, signOut, DEMO_EMAIL, DEMO_PASSWORD } from "@/auth";
import { orgs, stripeConnections, dunningRules, dunningEvents, plansBilling, users, customers, invoices, paymentFailures, notificationChannels, callOutcomes } from "@/db/schema";
import { getProvider, getStripeMode } from "@/lib/stripe/provider";
import { simulateConnect, simulateDisconnect, buildSimulatedEvent } from "@/lib/stripe/mock";
import { handleStripeEvent } from "@/lib/stripe/events";
import { runDunningCycle, approveAndSend, skipEvent } from "@/lib/dunning/engine";
import { runHealthCheck, getDemoOrg } from "@/lib/audit";
import { hashPassword } from "@/lib/crypto";
import { requireOrg, getSessionOrg, isEventOwnedByOrg, isInvoiceOwnedByOrg } from "@/lib/org";
import { getUserTier, isReadOnly, newTrialRow } from "@/lib/plans/plan";
import { ensureDefaultRules } from "@/lib/dunning/rules";

export async function signInDemoAction() {
  await getReadyDb();
  await signIn("credentials", { email: DEMO_EMAIL, password: DEMO_PASSWORD, redirectTo: "/dashboard" });
}

/** Real-account login: the editable form posts here (demo button stays below). */
export async function signInCredentialsAction(formData: FormData) {
  await getReadyDb();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  let dest = "/login?error=credentials";
  if (email && password) {
    try {
      const res = await signIn("credentials", { email, password, redirect: false, redirectTo: "/dashboard" });
      dest = typeof res === "string" && res ? res : "/dashboard";
    } catch {
      dest = "/login?error=credentials";
    }
  }
  redirect(dest);
}

export async function signUpAction(formData: FormData) {
  await getReadyDb();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const brandName = String(formData.get("brandName") ?? "").trim();
  const invoiceVolumeBracket = String(formData.get("invoiceVolumeBracket") ?? "");
  const invoicingPlatform = String(formData.get("invoicingPlatform") ?? "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) redirect("/signup?error=invalid_email");
  if (password.length < 8) redirect("/signup?error=weak_password");
  if (!brandName) redirect("/signup?error=missing_brand");
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  if (existing) redirect("/signup?error=email_taken");

  const [user] = await db.insert(users).values({ email, name: brandName, passwordHash: hashPassword(password) }).returning({ id: users.id });
  const [org] = await db
    .insert(orgs)
    .values({
      ownerUserId: user.id,
      name: brandName,
      brandName,
      replyToEmail: email,
      invoiceVolumeBracket: invoiceVolumeBracket || null,
      invoicingPlatform: invoicingPlatform || null,
    })
    .returning({ id: orgs.id });
  await db.insert(plansBilling).values({ userId: user.id, ...newTrialRow() });
  await db.insert(stripeConnections).values({ orgId: org.id, status: "disconnected" });
  await ensureDefaultRules(org.id);
  await signIn("credentials", { email, password, redirectTo: "/dashboard" });
}

export async function signOutAction() {
  await signOut({ redirectTo: "/" });
}

async function requireWritableOrg() {
  const { org } = await requireOrg();
  const tier = await getUserTier(org.ownerUserId);
  if (isReadOnly(tier)) redirect("/dashboard/billing?error=readonly");
  return org;
}

export async function simulateConnectAction() {
  const { org } = await requireOrg();
  await simulateConnect(org.id);
  revalidatePath("/dashboard/settings");
  revalidatePath("/dashboard");
}

export async function disconnectAction() {
  const { org } = await requireOrg();
  await simulateDisconnect(org.id);
  revalidatePath("/dashboard/settings");
}

export async function runReconcileAction() {
  const { org, conn } = await requireOrg();
  if (conn?.status === "active") {
    const provider = await getProvider();
    await provider.reconcile(conn.id);
  }
  revalidatePath("/dashboard");
}

export async function simulateEventAction(formData: FormData) {
  const { org } = await requireOrg();
  const kind = (formData.get("kind") as "payment_failed" | "invoice_paid") ?? "payment_failed";
  const event = await buildSimulatedEvent(kind, org.id);
  if (event) await handleStripeEvent(event);
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/invoices");
  revalidatePath("/dashboard/approvals");
}

export async function runDunningNowAction() {
  await requireOrg();
  await runDunningCycle();
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/approvals");
  revalidatePath("/dashboard/outbox");
}

export async function approveEventAction(formData: FormData) {
  const org = await requireWritableOrg();
  const id = formData.get("eventId") as string;
  if (!id || !(await isEventOwnedByOrg(id, org.id))) return;
  await approveAndSend(id);
  revalidatePath("/dashboard/approvals");
  revalidatePath("/dashboard/outbox");
}

/** Batch-approve every awaiting event of one tone (anti-pileup; pause checks still run per event). */
export async function batchApproveAction(formData: FormData) {
  const org = await requireWritableOrg();
  const tone = String(formData.get("tone") ?? "");
  if (!tone) return;
  const rows = await db
    .select({ id: dunningEvents.id })
    .from(dunningEvents)
    .innerJoin(dunningRules, eq(dunningRules.id, dunningEvents.ruleId))
    .where(and(eq(dunningRules.orgId, org.id), eq(dunningRules.tone, tone), eq(dunningEvents.status, "awaiting_approval")))
    .limit(200);
  for (const r of rows) await approveAndSend(r.id);
  revalidatePath("/dashboard/approvals");
  revalidatePath("/dashboard/outbox");
}

export async function skipEventAction(formData: FormData) {
  const org = await requireWritableOrg();
  const id = formData.get("eventId") as string;
  if (!id || !(await isEventOwnedByOrg(id, org.id))) return;
  await skipEvent(id);
  revalidatePath("/dashboard/approvals");
}

export async function saveRulesAction(formData: FormData) {
  const org = await requireWritableOrg();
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
  const org = await requireWritableOrg();
  const eventId = String(formData.get("eventId") ?? "");
  if (!eventId || !(await isEventOwnedByOrg(eventId, org.id))) return;
  const [ev] = await db.select().from(dunningEvents).where(eq(dunningEvents.id, eventId)).limit(1);
  if (!ev) return;
  await db.update(invoices).set({ promisedPaymentDate: new Date(Date.now() + 7 * 86_400_000) }).where(eq(invoices.id, ev.invoiceId));
  await db.update(dunningEvents).set({ status: "paused" }).where(eq(dunningEvents.id, eventId));
  revalidatePath("/dashboard/approvals");
}

export async function saveNotificationAction(formData: FormData) {
  const { org } = await requireOrg();
  const channel = String(formData.get("channel") ?? "email");
  const target = String(formData.get("target") ?? "").trim();
  if (!target) return;
  await db.insert(notificationChannels).values({ orgId: org.id, channel, target, enabled: true });
  revalidatePath("/dashboard/settings");
}

export async function toggleAutoApproveAction(formData: FormData) {
  const org = await requireWritableOrg();
  const category = String(formData.get("category") ?? "");
  const enable = String(formData.get("enable")) === "1";
  await db.update(dunningRules).set({ requireApproval: !enable }).where(and(eq(dunningRules.orgId, org.id), eq(dunningRules.category, category as "soft" | "expired" | "hard" | "invoice_unpaid")));
  revalidatePath("/dashboard/rules");
}

export async function saveOrgAction(formData: FormData) {
  const { org } = await requireOrg();
  const brandName = String(formData.get("brandName") ?? org.brandName).trim() || org.brandName;
  const replyToEmail = String(formData.get("replyToEmail") ?? org.replyToEmail).trim() || org.replyToEmail;
  await db.update(orgs).set({ brandName, replyToEmail }).where(eq(orgs.id, org.id));
  revalidatePath("/dashboard/settings");
}

export async function runAuditAction() {
  await getReadyDb();
  // Public health check: signed-in users audit their own org; anonymous
  // visitors audit the built-in demo dataset (no login wall on a public page).
  const so = await getSessionOrg();
  const orgId = so?.org.id ?? (await getDemoOrg())?.id;
  if (!orgId) redirect("/audit");
  const token = await runHealthCheck(orgId);
  redirect(`/audit/report/${token}`);
}

export async function subscribeAction(formData: FormData) {
  const session = await auth();
  if (!session) redirect("/login");
  const plan = String(formData.get("plan") ?? "");
  // Reject tampered plan values (an unknown plan would resolve to read-only).
  if (!["starter", "growth", "scale"].includes(plan)) return;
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
  // Mock subscribe (also upgrades out of trial / read-only)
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
  const { org, conn } = await requireOrg();
  const rows = await db
    .select({ inv: invoices, cust: customers })
    .from(invoices)
    .innerJoin(customers, eq(customers.id, invoices.customerId))
    .where(and(eq(invoices.connectionId, conn?.id ?? org.id), eq(invoices.status, "open")))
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

/** Import the last 90 days of Stripe history. Imported invoices stay PAUSED (backfill_status='imported') */
export async function runBackfillAction() {
  await requireWritableOrg();
  const { conn } = await requireOrg();
  if (!conn || conn.status !== "active") redirect("/dashboard/settings?error=not_connected");
  const provider = await getProvider();
  const list = await provider.fetchHistoricalInvoices(conn.id);
  let imported = 0;
  for (const h of list) {
    // Resolve or create the customer
    let customerId: string | undefined;
    if (h.stripeCustomerId) {
      const [cust] = await db
        .insert(customers)
        .values({ connectionId: conn.id, stripeCustomerId: h.stripeCustomerId, email: h.customerEmail, name: h.customerName ?? null })
        .onConflictDoUpdate({ target: [customers.connectionId, customers.stripeCustomerId], set: { email: h.customerEmail } })
        .returning({ id: customers.id });
      customerId = cust?.id;
    } else {
      const [cust] = await db
        .insert(customers)
        .values({ connectionId: conn.id, email: h.customerEmail, name: h.customerName ?? null })
        .returning({ id: customers.id });
      customerId = cust?.id;
    }
    if (!customerId) continue;

    const [existing] = await db.select({ id: invoices.id, backfillStatus: invoices.backfillStatus }).from(invoices).where(eq(invoices.stripeInvoiceId, h.stripeInvoiceId)).limit(1);
    if (existing) {
      // Re-import is idempotent: never resurrect confirmed or paid rows.
      if (existing.backfillStatus === "confirmed") continue;
      if (existing.backfillStatus === null) {
        await db.update(invoices).set({ backfillStatus: "imported" }).where(eq(invoices.id, existing.id));
        imported++;
      }
    } else {
      await db.insert(invoices).values({
        connectionId: conn.id,
        stripeInvoiceId: h.stripeInvoiceId,
        customerId,
        amountDue: h.amountDue,
        currency: h.currency ?? "usd",
        status: h.status,
        dueDate: h.dueDate,
        hostedUrl: h.hostedUrl ?? null,
        createdAtStripe: h.createdAtStripe,
        backfillStatus: "imported",
      });
      if (h.declineCode) {
        const { classifyDecline } = await import("@/lib/stripe/classify");
        await db.insert(paymentFailures).values({
          connectionId: conn.id,
          invoiceId: (await db.select({ id: invoices.id }).from(invoices).where(eq(invoices.stripeInvoiceId, h.stripeInvoiceId)).limit(1))[0].id,
          declineCode: h.declineCode,
          failureCategory: classifyDecline(h.declineCode),
          occurredAt: h.createdAtStripe,
        });
      }
      imported++;
    }
  }
  redirect("/dashboard/backfill?imported=" + imported);
}

/** Batch-confirm imported invoices by aging bucket; only then does the engine chase them. */
export async function confirmBackfillAction(formData: FormData) {
  await requireWritableOrg();
  const { conn } = await requireOrg();
  if (!conn) return;
  const buckets = formData.getAll("bucket").map(String); // "0_30" | "31_60" | "61p"
  if (buckets.length === 0) redirect("/dashboard/backfill");
  const rows = await db
    .select({ id: invoices.id, dueDate: invoices.dueDate })
    .from(invoices)
    .where(and(eq(invoices.connectionId, conn.id), eq(invoices.backfillStatus, "imported"), eq(invoices.status, "open")));
  const day = 86_400_000;
  const now = Date.now();
  const ids = rows
    .filter((r) => {
      const over = Math.floor((now - r.dueDate.getTime()) / day);
      if (buckets.includes("0_30") && over <= 30) return true;
      if (buckets.includes("31_60") && over > 30 && over <= 60) return true;
      if (buckets.includes("61p") && over > 60) return true;
      return false;
    })
    .map((r) => r.id);
  if (ids.length > 0) await db.update(invoices).set({ backfillStatus: "confirmed" }).where(inArray(invoices.id, ids));
  revalidatePath("/dashboard/backfill");
  revalidatePath("/dashboard/invoices");
  redirect("/dashboard/backfill?confirmed=" + ids.length);
}

/** Log a phone-call outcome from the call list; a promised date auto-pauses emails. */
export async function callOutcomeAction(formData: FormData) {
  const org = await requireWritableOrg();
  const invoiceId = String(formData.get("invoiceId") ?? "");
  const outcome = String(formData.get("outcome") ?? "");
  const promisedRaw = String(formData.get("promisedDate") ?? "");
  const note = String(formData.get("note") ?? "").trim();
  if (!invoiceId || !["connected", "promised", "no_answer"].includes(outcome)) return;
  if (!(await isInvoiceOwnedByOrg(invoiceId, org.id))) return;
  const promisedDate = outcome === "promised" && promisedRaw ? new Date(promisedRaw) : null;
  await db.insert(callOutcomes).values({ invoiceId, outcome, promisedDate, note: note || null });
  if (promisedDate) {
    await db.update(invoices).set({ promisedPaymentDate: promisedDate }).where(eq(invoices.id, invoiceId));
    // Only a FUTURE promise pauses emails; a past date is recorded but must not
    // strand events in a permanently paused state (engine resume channel agrees).
    if (promisedDate.getTime() > Date.now()) {
      await db.update(dunningEvents).set({ status: "paused" }).where(and(eq(dunningEvents.invoiceId, invoiceId), inArray(dunningEvents.status, ["awaiting_approval", "pending"])));
    }
  }
  revalidatePath("/dashboard");
}