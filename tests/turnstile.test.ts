import { describe, expect, it } from "vitest";
import { isTurnstileBypassed, isTurnstileWidgetEnabled, verifyTurnstile, type TurnstileEnv } from "@/lib/security/turnstile";

const devEnv: TurnstileEnv = { NODE_ENV: "development" };
const prodEnv: TurnstileEnv = { NODE_ENV: "production", TURNSTILE_SECRET: "secret" };

function fakeFetch(result: unknown, ok = true): typeof fetch {
  return (async () => ({ ok, json: async () => result })) as unknown as typeof fetch;
}

describe("isTurnstileBypassed", () => {
  it("bypasses locally when no secret is configured", () => {
    expect(isTurnstileBypassed(devEnv)).toBe(true);
  });

  it("never bypasses in production", () => {
    expect(isTurnstileBypassed({ NODE_ENV: "production" })).toBe(false);
  });

  it("does not bypass when a secret exists", () => {
    expect(isTurnstileBypassed({ NODE_ENV: "development", TURNSTILE_SECRET: "s" })).toBe(false);
  });
});

describe("isTurnstileWidgetEnabled", () => {
  it("stays disabled for a local widget without a secret", () => {
    expect(isTurnstileWidgetEnabled({ NODE_ENV: "development", TURNSTILE_SITE_KEY: "site" })).toBe(false);
  });

  it("enables a configured widget", () => {
    expect(isTurnstileWidgetEnabled({
      NODE_ENV: "production",
      TURNSTILE_SITE_KEY: "site",
      TURNSTILE_SECRET: "secret",
    })).toBe(true);
  });

  it("fails closed when production is missing the secret", () => {
    expect(isTurnstileWidgetEnabled({ NODE_ENV: "production", TURNSTILE_SITE_KEY: "site" })).toBe(true);
  });
});

describe("verifyTurnstile", () => {
  it("accepts locally without a token when bypassed", async () => {
    expect(await verifyTurnstile(undefined, "signup", { env: devEnv })).toBe(true);
  });

  it("rejects without a token in production", async () => {
    expect(await verifyTurnstile(undefined, "signup", { env: prodEnv })).toBe(false);
  });

  it("accepts a valid response", async () => {
    const fetchImpl = fakeFetch({ success: true, action: "signup", hostname: "app.example.com" });
    expect(await verifyTurnstile("token", "signup", { env: prodEnv, fetchImpl })).toBe(true);
  });

  it("rejects a mismatched action", async () => {
    const fetchImpl = fakeFetch({ success: true, action: "login", hostname: "app.example.com" });
    expect(await verifyTurnstile("token", "signup", { env: prodEnv, fetchImpl })).toBe(false);
  });

  it("rejects a mismatched hostname when one is expected", async () => {
    const env = { ...prodEnv, TURNSTILE_EXPECTED_HOSTNAME: "app.example.com" };
    const fetchImpl = fakeFetch({ success: true, action: "signup", hostname: "evil.example.com" });
    expect(await verifyTurnstile("token", "signup", { env, fetchImpl })).toBe(false);
  });

  it("rejects an unsuccessful response", async () => {
    const fetchImpl = fakeFetch({ success: false, "error-codes": ["timeout-or-duplicate"] });
    expect(await verifyTurnstile("token", "signup", { env: prodEnv, fetchImpl })).toBe(false);
  });

  it("fails closed when Cloudflare is unreachable", async () => {
    const fetchImpl = (async () => { throw new Error("network"); }) as unknown as typeof fetch;
    expect(await verifyTurnstile("token", "signup", { env: prodEnv, fetchImpl })).toBe(false);
  });

  it("fails closed on a non-200 response", async () => {
    const fetchImpl = fakeFetch({ success: true }, false);
    expect(await verifyTurnstile("token", "signup", { env: prodEnv, fetchImpl })).toBe(false);
  });
});
