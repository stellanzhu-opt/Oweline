import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import * as schema from '@/db/schema';
import { createBillingTestDb, TEST_USER_ID, TEST_ORG_ID, withCreemProducts } from './helpers/billing-db';
import { officialPaidSubscription, officialRefund, officialDispute } from './helpers/creem-fixtures';
import { handleCreemEvent } from '@/lib/billing/creem-events';
import { listEntitlementWindows } from '@/lib/billing/entitlements';
import { grantSendingBudget, reserveSendingBudget } from '@/lib/email/sending-budget';
import { resolveEffectiveTier } from '@/lib/plans/plan';
import { grantAdminPlan, revokeAdminPlanGrants } from '@/lib/billing/admin-grants';

let fixture: Awaited<ReturnType<typeof createBillingTestDb>>;
beforeAll(async () => { withCreemProducts(); fixture = await createBillingTestDb(); }, 60_000);
afterAll(async () => { await fixture?.cleanup(); });
beforeEach(async () => {
  await db.delete(schema.users);
  await db.delete(schema.providerEvents);
  await db.insert(schema.users).values({ id: TEST_USER_ID, email: 'owner@example.com', emailNormalized: 'owner@example.com', name: 'Owner' });
  await db.insert(schema.orgs).values({ id: TEST_ORG_ID, ownerUserId: TEST_USER_ID, name: 'Acme', brandName: 'Acme', replyToEmail: 'owner@example.com' });
  await db.insert(schema.plansBilling).values({ userId: TEST_USER_ID, plan: 'trial', status: 'active' });
});
const paid = (id: string, object = officialPaidSubscription()) => handleCreemEvent({ id, eventType: 'subscription.paid', object });

describe('official Creem payloads and replay integrity', () => {
  it('records gross payment, order and numeric transaction dates', async () => {
    const object = officialPaidSubscription({ paid: 5929 });
    expect((await paid('evt_paid', object)).ok).toBe(true);
    const [tx] = await db.select().from(schema.billingTransactions);
    expect(tx.paidCents).toBe(5929);
    expect(tx.orderId).toBe('ord_official');
    expect(tx.periodEnd?.toISOString()).toBe(object.current_period_end_date);
  });
  it('applies an official nested dispute and keeps the hold across payments', async () => {
    await paid('evt_paid');
    expect((await handleCreemEvent({ id: 'evt_dispute', eventType: 'dispute.created', object: officialDispute() })).ok).toBe(true);
    await paid('evt_after_dispute');
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe('read_only');
  });
  it('never resurrects a fully refunded payment when resent under a new event id', async () => {
    const object = officialPaidSubscription();
    await paid('evt_paid', object);
    expect((await handleCreemEvent({ id: 'evt_refund', eventType: 'refund.created', object: officialRefund(object) })).detail).toBe('refund_applied');
    await paid('evt_manual_resend', object);
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe('read_only');
    expect(await listEntitlementWindows(TEST_USER_ID)).toHaveLength(1);
  });
  it('replays an unmatched refund after the payment arrives', async () => {
    const object = officialPaidSubscription();
    await handleCreemEvent({ id: 'evt_refund_first', eventType: 'refund.created', object: officialRefund(object) });
    await paid('evt_late_paid', object);
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe('read_only');
    const [tx] = await db.select().from(schema.billingTransactions);
    expect(tx.refundedCents).toBe(4900);
  });
  it('serializes distinct event ids for one transaction without duplicate grants', async () => {
    const object = officialPaidSubscription();
    const results = await Promise.all(Array.from({ length: 6 }, (_, n) => paid(`evt_concurrent_${n}`, object)));
    expect(results.every((result) => result.ok)).toBe(true);
    expect(await listEntitlementWindows(TEST_USER_ID)).toHaveLength(1);
    expect(await db.select().from(schema.emailSendingGrants)).toHaveLength(1);
  });
  it('binds a replacement subscription and customer only after the previous one ended', async () => {
    await paid('evt_old');
    await db.update(schema.plansBilling).set({ status: 'canceled', providerStatus: 'expired', currentPeriodEnd: new Date(Date.now() - 1000) }).where(eq(schema.plansBilling.userId, TEST_USER_ID));
    const [attempt] = await db.insert(schema.checkoutSessions).values({ sessionId: 'checkout_replacement', tier: 'starter', cycle: 'month', userId: TEST_USER_ID, orgId: TEST_ORG_ID, priceId: 'prod_starter_month', status: 'completed' }).returning();
    const replacement = officialPaidSubscription({ subscriptionId: 'sub_new', customerId: 'cust_new', transactionId: 'tran_new' });
    expect((await paid('evt_new_unbound', replacement)).ok).toBe(false);
    replacement.metadata = { userId: TEST_USER_ID, checkoutAttemptId: attempt.id };
    expect((await paid('evt_new', replacement)).ok).toBe(true);
    const [row] = await db.select().from(schema.plansBilling);
    expect(row.stripeSubscriptionId).toBe('sub_new');
    expect(row.stripeCustomerId).toBe('cust_new');
  });
});

describe('sending allowance lifecycle', () => {
  const reserve = (tierId: 'starter' | 'growth', now: Date) => reserveSendingBudget({ orgId: TEST_ORG_ID, tierId, recipient: 'buyer@example.com', now });
  it('persists the base allowance at rollover so the second send cannot revive an old grant', async () => {
    await grantSendingBudget({ orgId: TEST_ORG_ID, tierId: 'growth', kind: 'tier_start', now: new Date('2026-01-25T12:00:00Z') });
    await reserve('starter', new Date('2026-02-01T12:00:00Z'));
    const result = await reserve('starter', new Date('2026-02-01T12:00:01Z'));
    expect(result.ok && result.reservation?.limits.monthly).toBe(1000);
    expect(result.ok && result.reservation?.limits.daily).toBe(100);
  });
  it('resets usage together with period keys when a renewal grants a new UTC month', async () => {
    await reserve('starter', new Date('2026-01-31T12:00:00Z'));
    await grantSendingBudget({ orgId: TEST_ORG_ID, tierId: 'starter', kind: 'tier_start', now: new Date('2026-02-01T12:00:00Z') });
    const [row] = await db.select().from(schema.emailSendingBudgets);
    expect(row.monthlyUsed).toBe(0);
    expect(row.dailyUsed).toBe(0);
  });
  it('clamps same-window allowance after a grant expires or is revoked', async () => {
    await grantSendingBudget({ orgId: TEST_ORG_ID, tierId: 'growth', kind: 'manual' });
    const result = await reserve('starter', new Date());
    expect(result.ok && result.reservation?.limits.monthly).toBe(1000);
  });
  it('applies an upgrade reference once under concurrent grant attempts', async () => {
    await grantSendingBudget({ orgId: TEST_ORG_ID, tierId: 'starter', kind: 'tier_start' });
    await Promise.all(Array.from({ length: 6 }, () => grantSendingBudget({ orgId: TEST_ORG_ID, tierId: 'growth', fromTierId: 'starter', kind: 'upgrade_prorated', reference: 'tran_upgrade_once' })));
    const grants = await db.select().from(schema.emailSendingGrants);
    expect(grants.filter((grant) => grant.reference === 'tran_upgrade_once')).toHaveLength(1);
  });
  it('enforces the daily limit atomically under concurrent reservations', async () => {
    const now = new Date();
    await db.insert(schema.emailSendingBudgets).values({ orgId: TEST_ORG_ID, monthlyPeriod: now.toISOString().slice(0, 7), dailyPeriod: now.toISOString().slice(0, 10), dailyUsed: 99 });
    const results = await Promise.all(Array.from({ length: 6 }, () => reserve('starter', now)));
    expect(results.filter((result) => result.ok)).toHaveLength(1);
  });
  it('keeps legacy paid coverage ahead of an operator fill-in grant', async () => {
    await db.update(schema.plansBilling).set({ plan: 'starter', currentPeriodEnd: new Date(Date.now() + 86_400_000), status: 'active' });
    await grantAdminPlan({ userId: TEST_USER_ID, createdBy: TEST_USER_ID, tier: 'growth', startsAt: new Date(Date.now() - 1000), endsAt: new Date(Date.now() + 86_400_000) });
    expect((await resolveEffectiveTier(TEST_USER_ID)).id).toBe('starter');
    await revokeAdminPlanGrants(TEST_USER_ID);
  });
});
