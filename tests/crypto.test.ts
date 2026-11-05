import { describe, it, expect } from "vitest";
import { encrypt, decrypt, signToken, verifyToken } from "@/lib/crypto";

describe("crypto AES-256-GCM", () => {
  it("round-trips plaintext", () => {
    const secret = "sk_test_live_stripe_token_abc123";
    const enc = encrypt(secret);
    expect(enc).not.toContain(secret);
    expect(decrypt(enc)).toBe(secret);
  });

  it("produces different ciphertexts for the same plaintext", () => {
    expect(encrypt("same")).not.toBe(encrypt("same"));
  });

  it("rejects tampered ciphertext", () => {
    const enc = encrypt("payment data");
    const parts = enc.split(".");
    const tampered = [parts[0], parts[1], Buffer.from("corrupted").toString("base64")].join(".");
    expect(() => decrypt(tampered)).toThrow();
  });

  it("rejects malformed payloads", () => {
    expect(() => decrypt("not-valid")).toThrow("Invalid encrypted payload");
  });
});

describe("unsubscribe token HMAC", () => {
  it("round-trips payload", () => {
    const payload = { email: "billing@acme.com", orgId: "org-uuid" };
    const token = signToken(payload);
    expect(verifyToken<typeof payload>(token)).toEqual(payload);
  });

  it("rejects tampered signatures", () => {
    const token = signToken({ email: "a@b.com" });
    const [body] = token.split(".");
    const forged = `${body}.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`;
    expect(verifyToken(forged)).toBeNull();
  });

  it("rejects malformed tokens", () => {
    expect(verifyToken("garbage")).toBeNull();
    expect(verifyToken("")).toBeNull();
  });

  it("rejects expired signed tokens", () => {
    const token = signToken({ email: "a@b.com" }, -1);
    expect(verifyToken(token)).toBeNull();
  });
});
