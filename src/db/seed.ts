import type { PgliteDatabase } from "drizzle-orm/pglite";
import type { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import { and, eq, sql } from "drizzle-orm";
import * as schema from "./schema";
import { DEMO_EMAIL } from "@/lib/demo-account";

export const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";
export const DEMO_ORG_ID = "00000000-0000-4000-8000-000000000002";
export const DEMO_CONN_ID = "00000000-0000-4000-8000-000000000003";

type DB = PgliteDatabase<typeof schema> & { $client: PGlite };

const globalForSeed = globalThis as unknown as { __chargetReady?: Promise<void> };

export function ensureDb(db: DB): Promise<void> {
  globalForSeed.__chargetReady ??= prepare(db);
  return globalForSeed.__chargetReady;
}

async function prepare(db: DB) {
  await ensureSchema(db);
  await runIncrementalMigrations(db);
  // Demo credentials and sample tenant data are a local-review fixture, never
  // a production bootstrap. A production database must start empty and only
  // contain data created through the real signup/OAuth flows.
  if (process.env.NODE_ENV !== "production") {
    await seedDemoData(db);
    await migrateDemoAccountEmail(db);
    await ensureDemoDefaultApprovals(db);
    await ensureDemoPlanRow(db);
    await ensureDemoLegalAcceptance(db);
    await ensureDemoReplyAddress(db);
  }
  await ensureLocalSecurityBackfill(db);
}

/**
 * Developer databases created before the Oweline rename still carry the old
 * demo email. Rename only that fixed demo user, and only while it still holds
 * the legacy address, so no real account is ever touched.
 */
async function migrateDemoAccountEmail(db: DB) {
  await db
    .update(schema.users)
    .set({ email: DEMO_EMAIL, emailNormalized: DEMO_EMAIL })
    .where(and(eq(schema.users.id, DEMO_USER_ID), eq(schema.users.email, "demo@charget.app")));
}

/** Demo fixture: the workspace owner always has the current legal-set acceptance. */
async function ensureDemoLegalAcceptance(db: DB) {
  await db.insert(schema.userLegalAcceptances).values({
    userId: DEMO_USER_ID,
    legalSetVersion: "2026-11-07-v1",
    termsAcceptedAt: new Date(),
    privacyAcknowledgedAt: new Date(),
    method: "email_signup",
    docHashes: { demo: true },
  }).onConflictDoNothing();
}

async function ensureDemoReplyAddress(db: DB) {
  const [org] = await db
    .select({ replyToEmail: schema.orgs.replyToEmail, replyToVerifiedAt: schema.orgs.replyToVerifiedAt })
    .from(schema.orgs)
    .where(eq(schema.orgs.id, DEMO_ORG_ID))
    .limit(1);
  if (!org) return;
  await db.insert(schema.emailReplyAddresses).values({
    orgId: DEMO_ORG_ID,
    email: org.replyToEmail,
    emailNorm: org.replyToEmail.toLowerCase(),
    status: org.replyToVerifiedAt ? "verified" : "pending",
    verifiedAt: org.replyToVerifiedAt,
    isDefault: true,
    createdBy: DEMO_USER_ID,
  }).onConflictDoNothing();
}

async function ensureLocalSecurityBackfill(db: DB) {
  await db
    .update(schema.users)
    .set({ emailVerifiedAt: new Date() })
    .where(eq(schema.users.id, DEMO_USER_ID));
  if (process.env.NODE_ENV === "production") return;
  const markerId = "local_review_email_verification_v1";
  const [marker] = await db
    .select({ id: schema.stripeEvents.id })
    .from(schema.stripeEvents)
    .where(eq(schema.stripeEvents.eventId, markerId))
    .limit(1);
  if (marker) return;
  await db.update(schema.users).set({ emailVerifiedAt: new Date() });
  await db.update(schema.orgs).set({ replyToVerifiedAt: new Date(), sendingStatus: "active" });
  await db.insert(schema.stripeEvents).values({
    eventId: markerId,
    type: "local.review.email_verification_backfill",
    source: "local",
    livemode: false,
  }).onConflictDoNothing();
}

/**
 * Older local databases may contain demo rules created when some categories
 * defaulted to auto-send. The review workspace must exercise the same
 * approval-first behavior promised to real users.
 */
async function ensureDemoDefaultApprovals(db: DB) {
  const markerId = "local_review_approval_defaults_v1";
  const [marker] = await db
    .select({ id: schema.stripeEvents.id })
    .from(schema.stripeEvents)
    .where(eq(schema.stripeEvents.eventId, markerId))
    .limit(1);
  if (marker) return;
  await db
    .update(schema.dunningRules)
    .set({ requireApproval: true })
    .where(eq(schema.dunningRules.orgId, DEMO_ORG_ID));
  await db.insert(schema.stripeEvents).values({ eventId: markerId, type: "local.review.approval_defaults" }).onConflictDoNothing();
}

/**
 * The demo account must never resolve to the read-only tier (it powers the
 * local review build). Idempotent: runs on every boot and repairs existing DBs
 * that predate the plan state machine.
 */
async function ensureDemoPlanRow(db: DB) {
  const [row] = await db
    .select({ id: schema.plansBilling.id })
    .from(schema.plansBilling)
    .where(eq(schema.plansBilling.userId, DEMO_USER_ID))
    .limit(1);
  if (!row) {
    await db
      .insert(schema.plansBilling)
      .values({ userId: DEMO_USER_ID, plan: "free", status: "active" })
      .onConflictDoNothing();
  }
  // Runs even when the plan row already exists: a legal version bump must
  // re-issue the demo account's acceptance so it can still open the dashboard.
  await db
    .insert(schema.legalSets)
    .values({
      version: "2026-11-07-v1",
      termsVersion: "2026-11-07",
      privacyVersion: "2026-11-07",
      dpaVersion: "2026-11-07",
      aupVersion: "2026-11-07",
      refundVersion: "2026-11-07",
      requiresReacceptance: false,
    })
    .onConflictDoNothing();
  await db
    .insert(schema.userLegalAcceptances)
    .values({
      userId: DEMO_USER_ID,
      legalSetVersion: "2026-11-07-v1",
      termsAcceptedAt: new Date(),
      privacyAcknowledgedAt: new Date(),
      method: "email_signup",
      docHashes: { demo: true },
    })
    .onConflictDoNothing();
}

/** Idempotent incremental migrations for existing databases (phase C onward). */
async function runIncrementalMigrations(db: DB) {
  const nc = await db.execute(sql`select to_regclass('public.notification_channels') as t`);
  const ncExists = (nc.rows?.[0] as { t: string | null } | undefined)?.t;
  if (!ncExists) {
    const stmts = fs.readFileSync(path.join(process.cwd(), "drizzle", "0001_phase_c.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts);
  }
  const co = await db.execute(sql`select to_regclass('public.call_outcomes') as t`);
  const coExists = (co.rows?.[0] as { t: string | null } | undefined)?.t;
  if (!coExists) {
    const stmts2 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0002_v1_2.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts2);
  }
  const sec = await db.execute(sql`select to_regclass('public.auth_tokens') as t`);
  const secExists = (sec.rows?.[0] as { t: string | null } | undefined)?.t;
  if (!secExists) {
    const stmts3 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0003_security_hardening.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts3);
  }
  const ledgerColumn = await db.execute(sql`
    select is_nullable
    from information_schema.columns
    where table_schema = 'public' and table_name = 'trial_ledger' and column_name = 'user_id'
    limit 1
  `);
  const ledgerConstraint = await db.execute(sql`
    select confdeltype
    from pg_constraint
    where conname = 'trial_ledger_user_id_users_id_fk'
    limit 1
  `);
  const nullable = (ledgerColumn.rows?.[0] as { is_nullable?: string } | undefined)?.is_nullable === "YES";
  const retainsTrial = (ledgerConstraint.rows?.[0] as { confdeltype?: string } | undefined)?.confdeltype === "n";
  if (!nullable || !retainsTrial) {
    const stmts4 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0004_retain_trial_ledger.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts4);
  }
  // Backfill eligibility for accounts created before the ledger existed.
  await db.execute(sql`
    insert into trial_ledger (user_id, org_id, email_normalized)
    select u.id, o.id, u.email_normalized
    from users u
    join orgs o on o.owner_user_id = u.id
    where u.email_normalized <> ''
    on conflict (email_normalized) do nothing
  `);
  const indexes = await db.execute(sql`select to_regclass('public.checkout_sessions_org_open_uq') as t`);
  const indexExists = (indexes.rows?.[0] as { t: string | null } | undefined)?.t;
  if (!indexExists) {
    const stmts5 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0005_security_concurrency_indexes.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts5);
  }
  // 0006: per-connection webhook signing secret for BYO-Key connections.
  const byoColumn = await db.execute(sql`
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'stripe_connections'
      and column_name = 'webhook_secret_encrypted'
    limit 1
  `);
  if (byoColumn.rows.length === 0) {
    const stmts6 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0006_byo_key_connections.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts6);
  }
  // 0007: quarterly/annual billing cycles on billing rows and checkout ledger.
  const cycleColumn = await db.execute(sql`
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'plans_billing'
      and column_name = 'billing_cycle'
    limit 1
  `);
  if (cycleColumn.rows.length === 0) {
    const stmts7 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0007_billing_cycles.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts7);
  }
  // 0008: soft quota, rule segmentation, multi-connection, refund ledger.
  const quotaColumn = await db.execute(sql`
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'orgs'
      and column_name = 'quota_exceeded_since'
    limit 1
  `);
  if (quotaColumn.rows.length === 0) {
    const stmts8 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0008_v1_8_entitlements.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts8);
  }
  // 0009: pre-due reminder trigger, weekly digest, outbound webhooks.
  const triggerColumn = await db.execute(sql`
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'dunning_rules'
      and column_name = 'trigger'
    limit 1
  `);
  if (triggerColumn.rows.length === 0) {
    const stmts9 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0009_v1_9_growth.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts9);
  }
  // 0010: email OTP challenges, consent ledger, trial abuse key, live-key MFA grace.
  const challengeTable = await db.execute(sql`
    select to_regclass('public.auth_challenges') as t
  `);
  if (!(challengeTable.rows?.[0] as { t: string | null } | undefined)?.t) {
    const stmts10 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0010_v2_0_auth.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts10);
  }
  // 0011: Google identities use the existing accounts table with a tenant FK
  // and one provider subject per row.
  const accountIdentityIndex = await db.execute(sql`select to_regclass('public.accounts_provider_account_uq') as t`);
  if (!(accountIdentityIndex.rows?.[0] as { t: string | null } | undefined)?.t) {
    const stmts11 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0011_google_oauth.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts11);
  }
  // 0012: legal acceptance records and authorization ledgers.
  const legalSetsTable = await db.execute(sql`select to_regclass('public.legal_sets') as t`);
  if (!(legalSetsTable.rows?.[0] as { t: string | null } | undefined)?.t) {
    const stmts12 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0012_legal_authorizations.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts12);
  }
  // 0013: admin role, signup attribution, self-hosted visit analytics.
  const roleColumn = await db.execute(sql`
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'users'
      and column_name = 'role'
    limit 1
  `);
  if (roleColumn.rows.length === 0) {
    const stmts13 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0013_admin_analytics.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts13);
  }
  // 0014: custom sending domains, verified Reply-To addresses and sender overrides.
  const senderDomainsTable = await db.execute(sql`select to_regclass('public.email_sender_domains') as t`);
  if (!(senderDomainsTable.rows?.[0] as { t: string | null } | undefined)?.t) {
    const stmts14 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0014_custom_sending_identities.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts14);
  }
  // 0015: provider policy gate, ownership, sending keys, quotas and attempts.
  const providerAccountsTable = await db.execute(sql`select to_regclass('public.email_provider_accounts') as t`);
  if (!(providerAccountsTable.rows?.[0] as { t: string | null } | undefined)?.t) {
    const stmts15 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0015_email_delivery_hardening.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts15);
  }
  const mailboxConnectionsTable = await db.execute(sql`select to_regclass('public.mailbox_connections') as t`);
  if (!(mailboxConnectionsTable.rows?.[0] as { t: string | null } | undefined)?.t) {
    const stmts16 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0016_gmail_send_only.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts16);
  }
  // 0017: P2 transport routing, mailboxes, SMTP credentials, Graph/SMTP policy
  // rows and contract-gated BYO-ESP. This remains additive and does not
  // rewrite existing Gmail or Resend records.
  const p2TransportTable = await db.execute(sql`select to_regclass('public.byo_esp_connections') as t`);
  if (!(p2TransportTable.rows?.[0] as { t: string | null } | undefined)?.t) {
    const stmts17 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0017_p2_email_transports.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts17);
  }

  // 0018: subscription lifecycle. Separates provider billing facts, change
  // requests, paid entitlement windows and resource locks. Additive only.
  const entitlementSegmentsTable = await db.execute(sql`select to_regclass('public.entitlement_segments') as t`);
  if (!(entitlementSegmentsTable.rows?.[0] as { t: string | null } | undefined)?.t) {
    const stmts18 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0018_billing_lifecycle.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts18);
  }

  // 0020: operator plan grants (fill-gap only) and site-visit ip_hash index.
  const adminPlanGrantsTable = await db.execute(sql`select to_regclass('public.admin_plan_grants') as t`);
  if (!(adminPlanGrantsTable.rows?.[0] as { t: string | null } | undefined)?.t) {
    const stmts20 = fs.readFileSync(path.join(process.cwd(), "drizzle", "0020_admin_plan_grants.sql"), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts20);
  }
  const billingReplay = await db.execute(sql`select to_regclass('public.provider_events_creem_retry_idx') as t`);
  if (!(billingReplay.rows?.[0] as { t: string | null } | undefined)?.t) {
    const migration = fs.readFileSync(path.join(process.cwd(), "drizzle", "0021_billing_replay_integrity.sql"), "utf8");
    await (db.$client as { exec: (statement: string) => Promise<unknown> }).exec(migration);
  }
  const stripeQueue = await db.execute(sql`select to_regclass('public.stripe_events_connection_idx') as t`);
  if (!(stripeQueue.rows?.[0] as { t: string | null } | undefined)?.t) {
    const migration = fs.readFileSync(path.join(process.cwd(), "drizzle", "0022_stripe_merchant_event_projection.sql"), "utf8");
    await (db.$client as { exec: (statement: string) => Promise<unknown> }).exec(migration);
  }
  const receivablesApproval = await db.execute(sql`select column_name from information_schema.columns
    where table_schema = 'public' and table_name = 'email_provider_accounts' and column_name = 'receivables_approval'`);
  if (!receivablesApproval.rows?.length) {
    const migration = fs.readFileSync(path.join(process.cwd(), "drizzle", "0023_receivables_reminder_safety.sql"), "utf8");
    await (db.$client as { exec: (statement: string) => Promise<unknown> }).exec(migration);
  }
  const workbench = await db.execute(sql`select to_regclass('public.receivables_product_events') as t`);
  if (!(workbench.rows[0] as { t: string | null } | undefined)?.t) {
    const migration = fs.readFileSync(path.join(process.cwd(), "drizzle", "0024_receivables_workbench.sql"), "utf8");
    await db.$client.exec(migration);
  }
  const cases = await db.execute(sql`select to_regclass('public.receivable_cases') as t`);
  if (!(cases.rows[0] as { t: string | null } | undefined)?.t) {
    const migration = fs.readFileSync(path.join(process.cwd(), "drizzle", "0025_receivable_cases.sql"), "utf8");
    await db.$client.exec(migration);
  }
  const externalPayments = await db.execute(sql`select to_regclass('public.external_payments') as t`);
  if (!(externalPayments.rows[0] as { t: string | null } | undefined)?.t) {
    const migration = fs.readFileSync(path.join(process.cwd(), "drizzle", "0026_external_payments.sql"), "utf8");
    await db.$client.exec(migration);
  }
  const paymentLedger = await db.execute(sql`select to_regclass('public.payment_facts') as t`);
  if (!(paymentLedger.rows[0] as { t: string | null } | undefined)?.t) {
    const migration = fs.readFileSync(path.join(process.cwd(), "drizzle", "0027_payment_ledger.sql"), "utf8");
    await db.$client.exec(migration);
  }
  const receivableAlerts = await db.execute(sql`select to_regclass('public.receivable_alerts') as t`);
  if (!(receivableAlerts.rows[0] as { t: string | null } | undefined)?.t) {
    const migration = fs.readFileSync(path.join(process.cwd(), "drizzle", "0028_receivables_tasks_alerts.sql"), "utf8");
    await db.$client.exec(migration);
  }
  const copilotDraftVersions = await db.execute(sql`select to_regclass('public.copilot_draft_versions') as t`);
  if (!(copilotDraftVersions.rows[0] as { t: string | null } | undefined)?.t) {
    const migration = fs.readFileSync(path.join(process.cwd(), "drizzle", "0029_copilot_draft_versions.sql"), "utf8");
    await db.$client.exec(migration);
  }
  const alertScan = await db.execute(sql`select to_regclass('public.receivable_alert_scan_state') as t`);
  if (!(alertScan.rows[0] as { t: string | null } | undefined)?.t) {
    const migration = fs.readFileSync(path.join(process.cwd(), "drizzle", "0030_receivable_alert_scan_state.sql"), "utf8");
    await db.$client.exec(migration);
  }
}

async function ensureSchema(db: DB) {
  const res = await db.execute(sql`select to_regclass('public.orgs') as t`);
  const exists = (res.rows?.[0] as { t: string | null } | undefined)?.t;
  if (exists) return;
  const dir = path.join(process.cwd(), "drizzle");
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  if (files.length === 0) throw new Error("No migration SQL found. Run: pnpm db:generate");
  for (const f of files) {
    const stmts = fs.readFileSync(path.join(dir, f), "utf8");
    await (db.$client as { exec: (s: string) => Promise<unknown> }).exec(stmts);
  }
  return;
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function seedDemoData(db: DB) {
  const orgs = await db.select({ id: schema.orgs.id }).from(schema.orgs).limit(1);
  if (orgs.length > 0) return;

  const rand = mulberry32(42);
  const day = 86_400_000;
  const now = Date.now();

  await db.insert(schema.users).values({
    id: DEMO_USER_ID,
    email: DEMO_EMAIL,
    emailNormalized: DEMO_EMAIL,
    name: "Demo Founder",
    emailVerifiedAt: new Date(),
  }).onConflictDoNothing();
  await db.insert(schema.orgs).values({
    id: DEMO_ORG_ID,
    ownerUserId: DEMO_USER_ID,
    name: "Demo Co",
    brandName: "Demo Co",
    replyToEmail: "billing@democo.com",
    replyToVerifiedAt: new Date(),
    sendingStatus: "active",
  });
  await db.insert(schema.stripeConnections).values({
    id: DEMO_CONN_ID,
    orgId: DEMO_ORG_ID,
    stripeAccountId: "acct_1DemoMerchant",
    scope: "read_only",
    status: "active",
    lastSyncAt: new Date(now - 2 * 3600_000),
  }).onConflictDoNothing();

  const customerSeed = [
    ["Acme Robotics", "ap@acmerobotics.com"], ["Brightline Studio", "finance@brightline.studio"],
    ["Cedar & Pine LLC", "ap@cedarpine.com"], ["Delta Analytics", "accounts@deltaanalytics.io"],
    ["Evergreen Consulting", "billing@evergreen.co"], ["Foxglove Media", "ap@foxglove.media"],
    ["Granite Works", "finance@graniteworks.com"], ["Halcyon Labs", "ap@halcyonlabs.ai"],
    ["Ironbark Software", "ar@ironbark.dev"], ["Juniper Freight", "ap@juniperfreight.com"],
  ] as const;

  const customers = await db
    .insert(schema.customers)
    .values(customerSeed.map(([name, email], i) => ({
      connectionId: DEMO_CONN_ID,
      stripeCustomerId: `cus_demo_${String(i + 1).padStart(3, "0")}`,
      email,
      name,
      billingContacts: i % 3 === 0 ? ["cfo@" + email.split("@")[1]] : [],
      // Demo metadata so Growth segmentation can be exercised locally.
      metadata: {
        tier: i % 3 === 0 ? "enterprise" : "standard",
        region: i % 2 === 0 ? "us" : "eu",
      },
    })))
    .returning({ id: schema.customers.id });

  const declineCodes = ["generic_decline", "insufficient_funds", "expired_card", "do_not_honor", "card_lost"];
  const invoiceRows: (typeof schema.invoices.$inferInsert)[] = [];
  for (let i = 0; i < 40; i++) {
    const createdAgo = 5 + Math.floor(rand() * 95); // 5..100 days ago
    const createdAt = new Date(now - createdAgo * day);
    const dueDate = new Date(createdAt.getTime() + 14 * day);
    const customer = customers[i % customers.length];
    const amount = (150 + Math.floor(rand() * 20) * 125) * 100; // $150..$2,525
    // ~55% paid; open invoices skew older so all aging buckets are populated
    const paid = rand() < 0.55 || createdAgo < 12;
    invoiceRows.push({
      connectionId: DEMO_CONN_ID,
      stripeInvoiceId: `in_demo_${String(i + 1).padStart(4, "0")}`,
      customerId: customer.id,
      amountDue: amount,
      amountTotal: amount,
      amountRemaining: paid ? 0 : amount,
      amountPaid: paid ? amount : 0,
      status: paid ? "paid" : "open",
      dueDate,
      hostedUrl: `https://invoice.stripe.com/i/acct_demo/test_${i + 1}`,
      paidAt: paid ? new Date(dueDate.getTime() - Math.floor(rand() * 5) * day) : null,
      createdAtStripe: createdAt,
    });
  }
  const invoices = await db.insert(schema.invoices).values(invoiceRows).returning({ id: schema.invoices.id, status: schema.invoices.status, createdAtStripe: schema.invoices.createdAtStripe });

  const open = invoices.filter((i) => i.status === "open");
  const failureTargets = open.slice(0, Math.min(10, open.length));
  const failures: (typeof schema.paymentFailures.$inferInsert)[] = [];
  failureTargets.forEach((inv, idx) => {
    const stripeAuto = idx % 3 === 0; // ~1/3 already recovered by Stripe
    failures.push({
      connectionId: DEMO_CONN_ID,
      invoiceId: inv.id,
      declineCode: declineCodes[idx % declineCodes.length],
      failureCategory: "soft", // corrected below via classify at event time; seed uses mapping
      occurredAt: new Date(inv.createdAtStripe.getTime() + 1 * day),
      resolvedAt: stripeAuto ? new Date(inv.createdAtStripe.getTime() + 2 * day) : null,
      resolution: stripeAuto ? "stripe_auto" : null,
    });
  });
  if (failures.length) await db.insert(schema.paymentFailures).values(failures);

  // Fix seeded categories using the real classifier
  const { classifyDecline } = await import("@/lib/stripe/classify");
  for (const f of failures) {
    await db
      .update(schema.paymentFailures)
      .set({ failureCategory: classifyDecline(f.declineCode) })
      .where(sql`${schema.paymentFailures.invoiceId} = ${f.invoiceId} and ${schema.paymentFailures.resolution} is not distinct from ${f.resolution ?? null} and ${schema.paymentFailures.occurredAt} = ${f.occurredAt}`);
  }

  const { ensureDefaultRules } = await import("@/lib/dunning/rules");
  await ensureDefaultRules(DEMO_ORG_ID);
}




