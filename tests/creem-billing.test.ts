import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  PRODUCT_ENV_KEYS,
  catalogEntryFromProductId,
  creemApiBase,
  creemConfigIssues,
  creemEnvironment,
  isCreemConfigured,
  productIdFor,
  productMatchesCatalog,
  verifyCreemSignature,
} from "@/lib/billing/creem";
import {
  creemStatusToPlanStatus,
  mapCreemEvent,
  type CreemEventInput,
} from "@/lib/billing/creem-events";
import { parseCreemSubscription } from "@/lib/billing/creem-contracts";

const secret = "whsec_test_secret";

const fullEnv = {
  CREEM_API_KEY: "creem_test_key",
  CREEM_API_BASE: "https://test-api.creem.io",
  CREEM_PRODUCT_STARTER_MONTH: "prod_sm",
  CREEM_PRODUCT_STARTER_QUARTER: "prod_sq",
  CREEM_PRODUCT_STARTER_YEAR: "prod_sy",
  CREEM_PRODUCT_GROWTH_MONTH: "prod_gm",
  CREEM_PRODUCT_GROWTH_QUARTER: "prod_gq",
  CREEM_PRODUCT_GROWTH_YEAR: "prod_gy",
};

function sign(raw: string, key = secret): string {
  return crypto.createHmac("sha256", key).update(raw).digest("hex");
}

describe("verifyCreemSignature", () => {
  const body = JSON.stringify({ id: "evt_1", eventType: "subscription.active", object: {} });

  it("accepts a valid HMAC hex signature", () => {
    expect(verifyCreemSignature(body, sign(body), secret)).toBe(true);
  });

  it("rejects a tampered body", () => {
    expect(verifyCreemSignature(body + " ", sign(body), secret)).toBe(false);
  });

  it("rejects a signature made with the wrong secret", () => {
    expect(verifyCreemSignature(body, sign(body, "other"), secret)).toBe(false);
  });

  it("rejects missing signature or secret", () => {
    expect(verifyCreemSignature(body, undefined, secret)).toBe(false);
    expect(verifyCreemSignature(body, sign(body), undefined)).toBe(false);
  });
});

describe("creem product mapping", () => {
  it("maps every tier and cycle to its own product id", () => {
    expect(productIdFor("starter", "month", fullEnv)).toBe("prod_sm");
    expect(productIdFor("starter", "quarter", fullEnv)).toBe("prod_sq");
    expect(productIdFor("starter", "year", fullEnv)).toBe("prod_sy");
    expect(productIdFor("growth", "month", fullEnv)).toBe("prod_gm");
    expect(productIdFor("growth", "quarter", fullEnv)).toBe("prod_gq");
    expect(productIdFor("growth", "year", fullEnv)).toBe("prod_gy");
  });

  it("reverse-maps a product id back to tier and cycle", () => {
    expect(catalogEntryFromProductId("prod_gq", fullEnv)).toEqual({ tier: "growth", cycle: "quarter" });
    expect(catalogEntryFromProductId("prod_sy", fullEnv)).toEqual({ tier: "starter", cycle: "year" });
  });

  it("fails closed for unknown or empty product ids", () => {
    expect(catalogEntryFromProductId("prod_unknown", fullEnv)).toBeNull();
    expect(catalogEntryFromProductId("", fullEnv)).toBeNull();
    expect(catalogEntryFromProductId(undefined, fullEnv)).toBeNull();
  });

  it("requires all six products plus an API key", () => {
    expect(isCreemConfigured(fullEnv)).toBe(true);
    expect(isCreemConfigured({ ...fullEnv, CREEM_API_KEY: "" })).toBe(false);
    expect(isCreemConfigured({ ...fullEnv, CREEM_PRODUCT_GROWTH_YEAR: "" })).toBe(false);
    expect(PRODUCT_ENV_KEYS).toHaveLength(6);
  });

  it("reports missing and duplicated configuration", () => {
    expect(creemConfigIssues(fullEnv)).toEqual([]);
    const missing = creemConfigIssues({ CREEM_API_KEY: "k" });
    expect(missing.some((issue) => issue.includes("CREEM_PRODUCT_STARTER_MONTH"))).toBe(true);
    const duplicate = creemConfigIssues({ ...fullEnv, CREEM_PRODUCT_GROWTH_YEAR: "prod_sm" });
    expect(duplicate.some((issue) => issue.includes("duplicates"))).toBe(true);
  });

  it("binds the key prefix to the matching Creem API environment", () => {
    expect(creemEnvironment(fullEnv)).toBe("test");
    expect(creemEnvironment({
      ...fullEnv,
      CREEM_API_KEY: "creem_live_key",
      CREEM_API_BASE: "https://api.creem.io",
    })).toBe("live");
    // Creem live keys carry no `live_` marker (verified against api.creem.io).
    expect(creemEnvironment({
      ...fullEnv,
      CREEM_API_KEY: "creem_fixture_obviously_not_a_real_key",
      CREEM_API_BASE: "https://api.creem.io",
    })).toBe("live");
    expect(creemEnvironment({
      ...fullEnv,
      CREEM_API_KEY: "creem_live_key",
      CREEM_API_BASE: "https://test-api.creem.io",
    })).toBeNull();
    expect(creemEnvironment({
      ...fullEnv,
      CREEM_API_KEY: "not_a_creem_key",
    })).toBeNull();
    expect(creemEnvironment({
      ...fullEnv,
      CREEM_API_BASE: "https://proxy.example.com",
    })).toBeNull();
  });

  it("reports a key/base environment mismatch", () => {
    const issues = creemConfigIssues({
      ...fullEnv,
      CREEM_API_KEY: "creem_live_key",
      CREEM_API_BASE: "https://test-api.creem.io",
    });
    expect(issues.some((issue) => issue.includes("does not match CREEM_API_BASE"))).toBe(true);
  });

  it("defaults to the production API base with test-mode override", () => {
    expect(creemApiBase({})).toBe("https://api.creem.io");
    expect(creemApiBase({ CREEM_API_BASE: "https://test-api.creem.io" })).toBe("https://test-api.creem.io");
  });
});

describe("productMatchesCatalog", () => {
  const product = {
    id: "prod_sq",
    price: 13_200,
    currency: "USD",
    billing_type: "recurring",
    billing_period: "every-three-months",
    status: "active",
  };

  it("accepts a product that matches the catalog exactly", () => {
    expect(productMatchesCatalog(product, "starter", "quarter")).toEqual({ ok: true });
  });

  it("rejects a price that does not match the catalog", () => {
    const result = productMatchesCatalog({ ...product, price: 1 }, "starter", "quarter");
    expect(result.ok).toBe(false);
  });

  it("rejects a mismatched billing period", () => {
    const result = productMatchesCatalog({ ...product, billing_period: "every-month" }, "starter", "quarter");
    expect(result).toMatchObject({ ok: false });
  });

  it("rejects non-USD pricing", () => {
    expect(productMatchesCatalog({ ...product, currency: "EUR" }, "starter", "quarter").ok).toBe(false);
  });

  it("rejects one-time products", () => {
    expect(productMatchesCatalog({ ...product, billing_type: "onetime" }, "starter", "quarter").ok).toBe(false);
  });

  it("rejects archived products", () => {
    expect(productMatchesCatalog({ ...product, status: "archived" }, "starter", "quarter").ok).toBe(false);
  });
});

describe("creemStatusToPlanStatus", () => {
  it("maps creem subscription statuses to local plan statuses", () => {
    expect(creemStatusToPlanStatus("active")).toBe("active");
    expect(creemStatusToPlanStatus("trialing")).toBe("trialing");
    expect(creemStatusToPlanStatus("past_due")).toBe("past_due");
    expect(creemStatusToPlanStatus("unpaid")).toBe("unpaid");
    expect(creemStatusToPlanStatus("paused")).toBe("paused");
    expect(creemStatusToPlanStatus("canceled")).toBe("canceled");
    expect(creemStatusToPlanStatus("expired")).toBe("canceled");
    expect(creemStatusToPlanStatus("scheduled_cancel")).toBe("active");
  });

  it("fails closed on unknown statuses", () => {
    expect(creemStatusToPlanStatus("surprise")).toBeNull();
  });
});

describe("mapCreemEvent", () => {
  const sub = {
    id: "sub_1",
    object: "subscription",
    status: "active",
    product: { id: "prod_gq", price: 32_100 },
    customer: { id: "cust_1", email: "c@example.com" },
    current_period_end_date: "2026-11-24T00:00:00.000Z",
  };

  it("maps a subscription event to a sync intent with tier, cycle and price", () => {
    const event: CreemEventInput = { id: "evt_a", eventType: "subscription.active", object: sub };
    expect(mapCreemEvent(event)).toMatchObject({
      kind: "sync",
      subscriptionId: "sub_1",
      customerId: "cust_1",
      productId: "prod_gq",
      status: "active",
      currentPeriodEnd: new Date("2026-11-24T00:00:00.000Z"),
      cancelAtPeriodEnd: false,
      customerEmail: "c@example.com",
      metadataUserId: null,
      productPrice: 32_100,
      eventType: "subscription.active",
    });
    // The parsed snapshot keeps the renewal facts apart from the period end.
    const intent = mapCreemEvent(event);
    expect(intent.kind).toBe("sync");
    if (intent.kind === "sync") {
      expect(intent.snapshot.id).toBe("sub_1");
      expect(intent.snapshot.productPriceCents).toBe(32_100);
    }
  });

  it("marks scheduled cancellations without dropping access yet", () => {
    const event: CreemEventInput = {
      id: "evt_b",
      eventType: "subscription.scheduled_cancel",
      object: sub,
    };
    expect(mapCreemEvent(event)).toMatchObject({ kind: "sync", cancelAtPeriodEnd: true, status: "active" });
  });

  it("keeps access when the provider status is literally scheduled_cancel", () => {
    const event: CreemEventInput = {
      id: "evt_b2",
      eventType: "subscription.scheduled_cancel",
      object: { ...sub, status: "scheduled_cancel" },
    };
    expect(mapCreemEvent(event)).toMatchObject({ kind: "sync", cancelAtPeriodEnd: true, status: "active" });
  });

  it("records a null price when Creem omits it", () => {
    const event: CreemEventInput = {
      id: "evt_c",
      eventType: "subscription.paid",
      object: { ...sub, product: { id: "prod_gq" } },
    };
    expect(mapCreemEvent(event)).toMatchObject({ kind: "sync", productPrice: null });
  });

  it("maps checkout.completed to a ledger completion intent", () => {
    const event: CreemEventInput = {
      id: "evt_d",
      eventType: "checkout.completed",
      object: { id: "ch_1", subscription: sub, customer: sub.customer },
    };
    expect(mapCreemEvent(event)).toEqual({ kind: "checkout_completed", checkoutId: "ch_1" });
  });

  it("routes a dispute to its own intent so sending can be suspended", () => {
    const event: CreemEventInput = {
      id: "evt_e",
      eventType: "dispute.created",
      object: { id: "dp_1" },
    };
    expect(mapCreemEvent(event)).toEqual({ kind: "dispute", object: { id: "dp_1" } });
  });

  it("routes a refund to its own intent so the entitlement can be closed", () => {
    const event: CreemEventInput = {
      id: "evt_e2",
      eventType: "refund.created",
      object: { transaction_id: "tx_1", amount: 32100 },
    };
    expect(mapCreemEvent(event)).toEqual({
      kind: "refund",
      transactionId: "tx_1",
      amountCents: 32100,
      object: { transaction_id: "tx_1", amount: 32100 },
    });
  });

  it("ignores unrelated events", () => {
    expect(mapCreemEvent({ id: "evt_f", eventType: "customer.created", object: {} })).toMatchObject({
      kind: "ignore",
    });
  });

  it("fails closed on malformed subscription payloads", () => {
    const event: CreemEventInput = { id: "evt_g", eventType: "subscription.active", object: {} };
    expect(mapCreemEvent(event)).toEqual({ kind: "reject", detail: "malformed_subscription" });
  });
});

describe("parseCreemSubscription", () => {
  it("accepts the camelCase shape returned by the Creem API and CLI", () => {
    const snapshot = parseCreemSubscription({
      id: "sub_api",
      status: "active",
      product: { id: "prod_gq", price: 32100 },
      customer: { id: "cust_api", email: "api@example.com" },
      metadata: { userId: "user_api" },
      currentPeriodStartDate: "2026-11-03T00:00:00.000Z",
      currentPeriodEndDate: "2026-12-03T00:00:00.000Z",
      nextTransactionDate: "2026-12-03T00:00:00.000Z",
      lastTransaction: {
        id: "tran_api",
        amount: 32100,
        paidAmount: 32100,
        taxAmount: 0,
        refundedAmount: null,
        order: { id: "ord_api" },
        createdAt: "2026-11-03T00:00:01.000Z",
      },
    });
    expect(snapshot).not.toBeNull();
    expect(snapshot?.periodStart?.toISOString()).toBe("2026-11-03T00:00:00.000Z");
    expect(snapshot?.periodEnd?.toISOString()).toBe("2026-12-03T00:00:00.000Z");
    expect(snapshot?.nextChargeAt?.toISOString()).toBe("2026-12-03T00:00:00.000Z");
    expect(snapshot?.lastTransaction?.paidCents).toBe(32100);
    expect(snapshot?.lastTransaction?.orderId).toBe("ord_api");
  });
});
