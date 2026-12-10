import { randomBytes } from "node:crypto";
import { resolveTxt } from "node:dns/promises";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { recoveryLinks, stripeConnections } from "@/db/schema";
import { connectionClient } from "./live";
import { expectedStripeLivemode, isMockStripeMode } from "./mode";
import { recoveryCredentialFingerprint } from "./recovery-links";

export function normalizeMerchantLink(input: string, kind: "portal" | "billing") {
  if (input.length > 2048 || /[\s\\]/.test(input)) return null;
  try {
    const url = new URL(input);
    const host = url.hostname;
    if (url.protocol !== "https:" || url.username || url.password || url.port || input.includes("?")
      || input.includes("#")) return null;
    if (kind === "portal") return host === "billing.stripe.com" && url.pathname.startsWith("/p/login/")
      ? url.toString() : null;
    return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host)
      && !/\.(?:example|invalid|test|localhost|local|internal|onion)$/.test(host)
      ? url.toString() : null;
  } catch {
    return null;
  }
}

async function scopedConnection(orgId: string, connectionId: string) {
  const [connection] = await db.select().from(stripeConnections).where(and(
    eq(stripeConnections.orgId, orgId), eq(stripeConnections.id, connectionId),
    eq(stripeConnections.status, "active"),
  )).limit(1);
  return connection?.stripeAccountId ? connection : null;
}

export async function registerMerchantLink(orgId: string, connectionId: string, kind: "portal" | "billing", input: string) {
  const url = normalizeMerchantLink(input, kind);
  const connection = await scopedConnection(orgId, connectionId);
  if (!url || !connection?.stripeAccountId) return false;
  const values = {
    connectionId, kind, url, accountId: connection.stripeAccountId, livemode: expectedStripeLivemode(),
    credentialFingerprint: recoveryCredentialFingerprint(connection),
    challenge: kind === "billing" ? randomBytes(24).toString("hex") : null,
    verifiedAt: null,
  };
  await db.insert(recoveryLinks).values(values).onConflictDoUpdate({
    target: [recoveryLinks.connectionId, recoveryLinks.kind], set: values,
  });
  return true;
}

export async function verifyMerchantLink(orgId: string, connectionId: string, kind: "portal" | "billing") {
  const connection = await scopedConnection(orgId, connectionId);
  if (!connection || isMockStripeMode()) return false;
  const [link] = await db.select().from(recoveryLinks).where(and(
    eq(recoveryLinks.connectionId, connectionId), eq(recoveryLinks.kind, kind),
  )).limit(1);
  const fingerprint = recoveryCredentialFingerprint(connection);
  if (!link || !normalizeMerchantLink(link.url, kind) || link.accountId !== connection.stripeAccountId
    || link.livemode !== expectedStripeLivemode() || link.credentialFingerprint !== fingerprint) return false;
  const sameRegistration = and(
    eq(recoveryLinks.connectionId, connectionId), eq(recoveryLinks.kind, kind),
    eq(recoveryLinks.credentialFingerprint, fingerprint), eq(recoveryLinks.url, link.url),
    link.challenge ? eq(recoveryLinks.challenge, link.challenge) : undefined,
  );
  async function markFailed() {
    await db.update(recoveryLinks).set({ verifiedAt: null }).where(sameRegistration);
    return false;
  }
  try {
    if (kind === "billing") {
      if (!link.challenge) return false;
      const records = await resolveTxt(`_oweline-billing.${new URL(link.url).hostname}`);
      if (!records.some((parts) => parts.join("") === `oweline-billing=${link.challenge}`)) return markFailed();
    } else {
      const { stripe, requestOptions } = connectionClient(connection);
      let found = false;
      for await (const configuration of stripe.billingPortal.configurations.list({ active: true, limit: 100 }, requestOptions)) {
        if (configuration.livemode === link.livemode && configuration.login_page.enabled
          && configuration.login_page.url === link.url) { found = true; break; }
      }
      if (!found) return markFailed();
    }
  } catch {
    return markFailed();
  }
  const current = await scopedConnection(orgId, connectionId);
  if (!current || recoveryCredentialFingerprint(current) !== fingerprint) return false;
  const [updated] = await db.update(recoveryLinks).set({ verifiedAt: new Date() }).where(sameRegistration).returning({ kind: recoveryLinks.kind });
  return Boolean(updated);
}
