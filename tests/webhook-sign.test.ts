import { describe, expect, it } from "vitest";
import { signWebhookPayload } from "@/lib/webhooks/dispatch";
import crypto from "node:crypto";

describe("signWebhookPayload", () => {
  it("returns a sha256 prefixed HMAC over timestamp.body", () => {
    const secret = "whsec_test";
    const body = JSON.stringify({ hello: "world" });
    const expected = `sha256=${crypto.createHmac("sha256", secret).update(`1700000000.${body}`).digest("hex")}`;
    expect(signWebhookPayload(secret, 1_700_000_000, body)).toBe(expected);
  });

  it("changes when the body changes", () => {
    const a = signWebhookPayload("s", 1, "{\"a\":1}");
    const b = signWebhookPayload("s", 1, "{\"a\":2}");
    expect(a).not.toBe(b);
  });

  it("changes when the timestamp changes", () => {
    expect(signWebhookPayload("s", 1, "{}")).not.toBe(signWebhookPayload("s", 2, "{}"));
  });
});
