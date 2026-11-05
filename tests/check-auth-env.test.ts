import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const {
  inspectAuthEnv,
  parseAuthFrom,
  scanEnvText,
} = require("../scripts/check-auth-env.cjs") as {
  inspectAuthEnv: (input: {
    combinedEnv: Record<string, string | undefined>;
    processEnv: Record<string, string | undefined>;
    loadedEnvFiles: Array<{ path: string; env: Record<string, string | undefined> }>;
  }) => {
    effectiveMode: string;
    authMailReady: boolean;
    overallPass: boolean;
    rows: Array<{
      name: string;
      source: string;
      present: boolean;
      nonEmpty: boolean;
      formatValid: boolean;
      overridden: boolean;
      note: string;
    }>;
  };
  parseAuthFrom: (value: unknown) => { valid: boolean; reason: string; domain?: string };
  scanEnvText: (text: string, key: string) => {
    count: number;
    exactLineStart: number;
    leadingWhitespace: number;
    exportPrefix: number;
    spaceBeforeEquals: number;
  };
};

const completeEnv = {
  AUTH_MAIL_MODE: "live",
  AUTH_FROM: "Oweline <no-reply@auth.oweline.com>",
  AUTH_RESEND_API_KEY: "synthetic-auth-key",
  AUTH_MAIL_DAILY_BUDGET: "50",
  TURNSTILE_SITE_KEY: "synthetic-site-key",
  TURNSTILE_SECRET: "synthetic-secret",
};

describe("check-auth-env", () => {
  it("passes a complete live configuration without exposing values", () => {
    const inspection = inspectAuthEnv({
      combinedEnv: completeEnv,
      processEnv: {},
      loadedEnvFiles: [{ path: ".env.local", env: completeEnv }],
    });

    expect(inspection.effectiveMode).toBe("live");
    expect(inspection.authMailReady).toBe(true);
    expect(inspection.overallPass).toBe(true);
    expect(inspection.rows.every((row) => row.source === ".env.local")).toBe(true);
    expect(inspection.rows.every((row) => row.overridden === false)).toBe(true);
  });

  it("derives live mode from complete credentials when the mode key is absent", () => {
    const env = { ...completeEnv, AUTH_MAIL_MODE: undefined };
    const inspection = inspectAuthEnv({
      combinedEnv: env,
      processEnv: {},
      loadedEnvFiles: [{ path: ".env.local", env }],
    });

    expect(inspection.effectiveMode).toBe("live");
    expect(inspection.authMailReady).toBe(true);
  });

  it("fails live mode when the authentication key is missing", () => {
    const env = { ...completeEnv, AUTH_RESEND_API_KEY: undefined };
    const inspection = inspectAuthEnv({
      combinedEnv: env,
      processEnv: {},
      loadedEnvFiles: [{ path: ".env.local", env }],
    });
    const keyRow = inspection.rows.find((row) => row.name === "AUTH_RESEND_API_KEY");

    expect(keyRow?.present).toBe(false);
    expect(keyRow?.formatValid).toBe(false);
    expect(inspection.authMailReady).toBe(false);
    expect(inspection.overallPass).toBe(false);
  });

  it("marks process environment values as overriding environment files", () => {
    const fileEnv = { ...completeEnv, AUTH_MAIL_MODE: "live" };
    const processEnv = { AUTH_MAIL_MODE: "mock" };
    const inspection = inspectAuthEnv({
      combinedEnv: { ...fileEnv, AUTH_MAIL_MODE: "mock" },
      processEnv,
      loadedEnvFiles: [{ path: ".env.local", env: fileEnv }],
    });
    const modeRow = inspection.rows.find((row) => row.name === "AUTH_MAIL_MODE");

    expect(inspection.effectiveMode).toBe("mock");
    expect(modeRow?.source).toBe("process environment");
    expect(modeRow?.overridden).toBe(true);
  });

  it("rejects a sender outside auth.oweline.com", () => {
    expect(parseAuthFrom("Oweline <no-reply@example.com>")).toEqual({
      valid: false,
      reason: "unexpected_domain",
      domain: "example.com",
    });
  });

  it("detects duplicate, leading-space, export-prefix and spaced-equals forms", () => {
    const result = scanEnvText([
      "AUTH_FROM=\"Oweline <no-reply@auth.oweline.com>\"",
      " export AUTH_FROM = \"Oweline <no-reply@auth.oweline.com>\"",
    ].join("\n"), "AUTH_FROM");

    expect(result).toEqual({
      count: 2,
      exactLineStart: 1,
      leadingWhitespace: 1,
      exportPrefix: 1,
      spaceBeforeEquals: 1,
    });
  });

  it("rejects a non-positive daily budget", () => {
    const inspection = inspectAuthEnv({
      combinedEnv: { ...completeEnv, AUTH_MAIL_DAILY_BUDGET: "0" },
      processEnv: {},
      loadedEnvFiles: [{ path: ".env.local", env: completeEnv }],
    });
    const budgetRow = inspection.rows.find((row) => row.name === "AUTH_MAIL_DAILY_BUDGET");

    expect(budgetRow?.formatValid).toBe(false);
    expect(inspection.authMailReady).toBe(false);
  });
});