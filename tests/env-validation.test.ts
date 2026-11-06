import { describe, expect, it } from "vitest";
import { formatEnvIssues, productionEnvIssues } from "@/lib/env";

const baseValidEnv: Record<string, string> = {
  NODE_ENV: "production",
  DATABASE_URL: "postgres://u:p@db.example.com:5432/charget",
  AUTH_SECRET: "a".repeat(32),
  NEXT_PUBLIC_APP_URL: "https://app.example.com",
  AUTH_URL: "https://app.example.com",
  ENCRYPTION_KEY: "k".repeat(32),
  CREEM_API_KEY: "creem_test_placeholder",
  CREEM_API_BASE: "https://test-api.creem.io",
  CREEM_WEBHOOK_SECRET: "whsec_test",
  CREEM_PRODUCT_STARTER_MONTH: "prod_sm",
  CREEM_PRODUCT_STARTER_QUARTER: "prod_sq",
  CREEM_PRODUCT_STARTER_YEAR: "prod_sy",
  CREEM_PRODUCT_GROWTH_MONTH: "prod_gm",
  CREEM_PRODUCT_GROWTH_QUARTER: "prod_gq",
  CREEM_PRODUCT_GROWTH_YEAR: "prod_gy",
  RESEND_API_KEY: "re_test",
  RESEND_DOMAIN_API_KEY: "re_domain_test",
  RESEND_MODE: "live",
  RESEND_FROM: "Oweline <billing@example.com>",
  RESEND_WEBHOOK_SECRET: "whsec_resend",
  AUTH_FROM: "Oweline <no-reply@auth.example.com>",
  AUTH_RESEND_API_KEY: "re_auth_test",
  TURNSTILE_SITE_KEY: "site_key",
  TURNSTILE_SECRET: "turnstile_secret",
  AUTH_MAIL_DAILY_BUDGET: "500",
  CRON_SECRET: "cron_secret",
};

describe("productionEnvIssues", () => {
  it("returns no issues for a complete production environment", () => {
    expect(productionEnvIssues(baseValidEnv)).toEqual([]);
  });

  it("returns no issues outside production", () => {
    expect(productionEnvIssues({ ...baseValidEnv, NODE_ENV: "development" })).toEqual([]);
  });

  it("reports every missing required key", () => {
    const env = { NODE_ENV: "production" };
    const issues = productionEnvIssues(env);
    const keys = issues.map((i) => i.key);
    for (const required of [
      "DATABASE_URL",
      "AUTH_SECRET",
      "NEXT_PUBLIC_APP_URL",
      "ENCRYPTION_KEY",
      "CREEM_API_KEY",
      "CREEM_WEBHOOK_SECRET",
      "CREEM_PRODUCT_STARTER_MONTH",
      "CREEM_PRODUCT_STARTER_QUARTER",
      "CREEM_PRODUCT_STARTER_YEAR",
      "CREEM_PRODUCT_GROWTH_MONTH",
      "CREEM_PRODUCT_GROWTH_QUARTER",
      "CREEM_PRODUCT_GROWTH_YEAR",
      "RESEND_API_KEY",
      "RESEND_MODE",
      "RESEND_FROM",
      "AUTH_FROM",
      "AUTH_RESEND_API_KEY",
      "TURNSTILE_SITE_KEY",
      "TURNSTILE_SECRET",
      "AUTH_MAIL_DAILY_BUDGET",
      "CRON_SECRET",
    ]) {
      expect(keys).toContain(required);
    }
  });

  it("rejects non-https app url in production", () => {
    const issues = productionEnvIssues({ ...baseValidEnv, NEXT_PUBLIC_APP_URL: "http://app.example.com" });
    expect(issues.map((i) => i.key)).toContain("NEXT_PUBLIC_APP_URL");
  });

  it("rejects a short ENCRYPTION_KEY", () => {
    const issues = productionEnvIssues({ ...baseValidEnv, ENCRYPTION_KEY: "short" });
    expect(issues.map((i) => i.key)).toContain("ENCRYPTION_KEY");
  });

  it("rejects a short AUTH_SECRET", () => {
    const issues = productionEnvIssues({ ...baseValidEnv, AUTH_SECRET: "tooshort" });
    expect(issues.map((i) => i.key)).toContain("AUTH_SECRET");
  });

  it("rejects invalid STRIPE_EXPECT_LIVEMODE values", () => {
    const issues = productionEnvIssues({ ...baseValidEnv, STRIPE_EXPECT_LIVEMODE: "maybe" });
    expect(issues.map((i) => i.key)).toContain("STRIPE_EXPECT_LIVEMODE");
  });

  it("rejects an invalid auth mail budget", () => {
    const issues = productionEnvIssues({ ...baseValidEnv, AUTH_MAIL_DAILY_BUDGET: "0" });
    expect(issues.map((i) => i.key)).toContain("AUTH_MAIL_DAILY_BUDGET");
  });

  it("rejects an invalid AUTH_MAIL_MODE", () => {
    const issues = productionEnvIssues({ ...baseValidEnv, AUTH_MAIL_MODE: "preview" });
    expect(issues.map((i) => i.key)).toContain("AUTH_MAIL_MODE");
  });

  it("rejects an invalid public deployment switch", () => {
    const issues = productionEnvIssues({ ...baseValidEnv, PUBLIC_CHECKOUT_ENABLED: "maybe" });
    expect(issues.map((i) => i.key)).toContain("PUBLIC_CHECKOUT_ENABLED");
  });

  it("rejects a non-https AUTH_URL", () => {
    const issues = productionEnvIssues({ ...baseValidEnv, AUTH_URL: "http://app.example.com" });
    expect(issues.map((i) => i.key)).toContain("AUTH_URL");
  });

  it("rejects mock authentication mail in production", () => {
    const issues = productionEnvIssues({ ...baseValidEnv, AUTH_MAIL_MODE: "mock" });
    expect(issues).toContainEqual({
      key: "AUTH_MAIL_MODE",
      problem: "cannot be mock in production",
    });
  });

  it("rejects duplicate Creem product ids", () => {
    const issues = productionEnvIssues({ ...baseValidEnv, CREEM_PRODUCT_GROWTH_YEAR: "prod_sm" });
    expect(issues.map((i) => i.key)).toContain("CREEM_PRODUCT_GROWTH_YEAR");
  });

  it("rejects a Creem key that does not match the API base", () => {
    const issues = productionEnvIssues({
      ...baseValidEnv,
      CREEM_API_KEY: "creem_live_placeholder",
      CREEM_API_BASE: "https://test-api.creem.io",
    });
    expect(issues.map((i) => i.key)).toContain("CREEM_API_KEY");
  });

  it("requires Gmail OAuth configuration only when Gmail sending is enabled", () => {
    expect(productionEnvIssues({ ...baseValidEnv, GMAIL_SEND_ENABLED: "false" })).toEqual([]);
    const enabled = productionEnvIssues({ ...baseValidEnv, GMAIL_SEND_ENABLED: "true" });
    expect(enabled.map((issue) => issue.key)).toEqual(
      expect.arrayContaining([
        "GMAIL_OAUTH_CLIENT_ID",
        "GMAIL_OAUTH_CLIENT_SECRET",
        "GMAIL_SEND_MODE",
      ]),
    );
  });

  it("keeps Graph, SMTP and BYO-ESP disabled without their optional configuration", () => {
    expect(productionEnvIssues({
      ...baseValidEnv,
      GRAPH_SEND_ENABLED: "false",
      SMTP_SEND_ENABLED: "false",
      BYO_ESP_ENABLED: "false",
    })).toEqual([]);
  });

  it("requires Resend domain credentials only when business sending is enabled", () => {
    const env: Record<string, string> = { ...baseValidEnv };
    delete env.RESEND_DOMAIN_API_KEY;
    delete env.RESEND_WEBHOOK_SECRET;
    delete env.RESEND_DOMAIN_REGION;

    expect(productionEnvIssues({ ...env, BUSINESS_SEND_ENABLED: "false" })).toEqual([]);

    const enabled = productionEnvIssues({ ...env, BUSINESS_SEND_ENABLED: "true" });
    expect(enabled.map((issue) => issue.key)).toEqual(
      expect.arrayContaining([
        "RESEND_DOMAIN_API_KEY",
        "RESEND_DOMAIN_REGION",
        "RESEND_WEBHOOK_SECRET",
      ]),
    );
  });

  it("formats issues readably", () => {
    const text = formatEnvIssues([{ key: "AUTH_SECRET", problem: "is required" }]);
    expect(text).toBe("AUTH_SECRET: is required");
  });
});


