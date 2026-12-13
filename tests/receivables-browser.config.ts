import { defineConfig } from "@playwright/test";
import base from "../playwright.config";

export default defineConfig({
  ...base,
  webServer: Array.isArray(base.webServer) || !base.webServer ? base.webServer : {
    ...base.webServer,
    env: { ...base.webServer.env, RECEIVABLES_WORKBENCH_ORGS: "*", RECEIVABLES_CASE_WORKFLOW_ORGS: "*",
      RECEIVABLES_EXTERNAL_PAYMENT_ORGS: "*", RECEIVABLES_LEDGER_READ_ORGS: "*",
      RECEIVABLES_TASK_ORGS: "*", RECEIVABLES_ALERT_ORGS: "*", RECEIVABLES_COPILOT_ORGS: "*" },
  },
  testDir: ".",
  projects: [{
    name: "receivables",
    testMatch: "receivables-browser.spec.ts",
    use: { browserName: "chromium" },
  }],
});
