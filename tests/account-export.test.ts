import { describe, expect, it } from "vitest";
import { exportStripeConnection } from "@/lib/security/account-export";
import type { stripeConnections } from "@/db/schema";

describe("account connection export", () => {
  it("exports connection metadata without encrypted or future credential fields", () => {
    const row = { id: "connection", orgId: "org", status: "connected", displayName: "Business", accessTokenEncrypted: "fixture-access-cipher", webhookSecretEncrypted: "fixture-webhook-cipher", futureCredential: "fixture-secret" } as unknown as typeof stripeConnections.$inferSelect;
    const result = exportStripeConnection(row);
    expect(result.id).toBe("connection");
    expect(result.status).toBe("connected");
    expect(JSON.stringify(result)).not.toContain("fixture-");
    expect(result).not.toHaveProperty("accessTokenEncrypted");
    expect(result).not.toHaveProperty("webhookSecretEncrypted");
    expect(result).not.toHaveProperty("futureCredential");
  });
});
