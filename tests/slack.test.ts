import { describe, expect, it } from "vitest";
import { isAllowedSlackWebhook } from "@/lib/notify/slack";

describe("isAllowedSlackWebhook", () => {
  it("accepts a real Slack incoming webhook", () => {
    expect(isAllowedSlackWebhook("https://hooks.slack.com/services/T000/B000/XXXX")).toBe(true);
  });

  it("rejects other hosts", () => {
    expect(isAllowedSlackWebhook("https://example.com/services/T/B/X")).toBe(false);
    expect(isAllowedSlackWebhook("https://hooks.slack.com.evil.test/services/x")).toBe(false);
  });

  it("rejects non-https and local targets", () => {
    expect(isAllowedSlackWebhook("http://hooks.slack.com/services/T/B/X")).toBe(false);
    expect(isAllowedSlackWebhook("https://127.0.0.1/services/x")).toBe(false);
    expect(isAllowedSlackWebhook("https://localhost/services/x")).toBe(false);
  });

  it("rejects credentials in the URL", () => {
    expect(isAllowedSlackWebhook("https://user:pass@hooks.slack.com/services/T/B/X")).toBe(false);
  });

  it("rejects malformed input", () => {
    expect(isAllowedSlackWebhook("")).toBe(false);
    expect(isAllowedSlackWebhook("not-a-url")).toBe(false);
  });

  it("requires the services path", () => {
    expect(isAllowedSlackWebhook("https://hooks.slack.com/other")).toBe(false);
  });
});
