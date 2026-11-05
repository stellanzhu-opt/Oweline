import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  byoEspConnections,
  byoEspContracts,
  orgEmailTransportEntitlements,
} from "@/db/schema";
import { getOrgTier } from "@/lib/plans/plan";
import { policyReviewFresh } from "./provider-policy";
import { getProviderAccount } from "./provider-policy";

export type ByoEspEligibility =
  | { ok: true; contractId: string; maxRecipientsPerMonth: number }
  | {
      ok: false;
      reason:
        | "byo_esp_disabled"
        | "byo_esp_scale_required"
        | "byo_esp_contract_missing"
        | "byo_esp_entitlement_missing"
        | "byo_esp_policy_blocked";
    };

export async function byoEspEligibility(orgId: string): Promise<ByoEspEligibility> {
  if (process.env.BYO_ESP_ENABLED !== "true") return { ok: false, reason: "byo_esp_disabled" };
  const { tier } = await getOrgTier(orgId);
  if (tier.id !== "scale") return { ok: false, reason: "byo_esp_scale_required" };
  const [contract] = await db.select().from(byoEspContracts).where(and(
    eq(byoEspContracts.orgId, orgId),
    eq(byoEspContracts.provider, "resend"),
    eq(byoEspContracts.status, "active"),
  )).limit(1);
  if (!contract || (contract.validUntil && contract.validUntil.getTime() <= Date.now())) {
    return { ok: false, reason: "byo_esp_contract_missing" };
  }
  const [entitlement] = await db.select().from(orgEmailTransportEntitlements).where(and(
    eq(orgEmailTransportEntitlements.orgId, orgId),
    eq(orgEmailTransportEntitlements.transportKind, "byo_esp"),
    eq(orgEmailTransportEntitlements.provider, "resend"),
    eq(orgEmailTransportEntitlements.status, "active"),
  )).limit(1);
  if (!entitlement) return { ok: false, reason: "byo_esp_entitlement_missing" };
  const account = await getProviderAccount("byo_resend", "byo_esp");
  if (!account || !policyReviewFresh(account)) {
    return { ok: false, reason: "byo_esp_policy_blocked" };
  }
  return {
    ok: true,
    contractId: contract.id,
    maxRecipientsPerMonth: contract.maxRecipientsPerMonth,
  };
}

export async function revokeByoEspConnection(input: {
  orgId: string;
  connectionId: string;
}): Promise<{ ok: true } | { ok: false; reason: "not_found" }> {
  const [connection] = await db.select({ id: byoEspConnections.id })
    .from(byoEspConnections)
    .where(and(
      eq(byoEspConnections.id, input.connectionId),
      eq(byoEspConnections.orgId, input.orgId),
    ))
    .limit(1);
  if (!connection) return { ok: false, reason: "not_found" };
  await db.delete(byoEspConnections).where(eq(byoEspConnections.id, connection.id));
  return { ok: true };
}
