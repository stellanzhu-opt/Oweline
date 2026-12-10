import { describe, it, expect } from "vitest";
import { escapeHtml, buildDunningEmail } from "@/lib/email/templates";

describe("escapeHtml", () => {
  it("escapes the five HTML-sensitive characters", () => {
    expect(escapeHtml(`<a href="x">&'\"</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&amp;&#39;&quot;&lt;/a&gt;");
  });
});

describe("buildDunningEmail injection guard", () => {
  const base = {
    brandName: "Demo Co",
    customerName: "Ada",
    invoiceRef: "#0001",
    amountDueCents: 12500,
    dueDate: new Date("2026-01-15T00:00:00Z"),
    now: new Date("2026-01-10T00:00:00Z"),
    hostedUrl: "https://invoice.stripe.com/i/test",
    tone: "friendly" as const,
    category: "soft",
    unsubscribeUrl: "https://app.test/api/unsubscribe/token",
  };

  it("escapes a malicious brand name in the HTML body", () => {
    const { html } = buildDunningEmail({ ...base, brandName: `<img src=x onerror=alert(1)>` });
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x");
  });

  it("escapes a malicious customer name in the greeting", () => {
    const { html } = buildDunningEmail({ ...base, customerName: `<script>alert(1)</script>` });
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("keeps legitimate content intact", () => {
    const { subject, html } = buildDunningEmail(base);
    expect(subject).toContain("Demo Co");
    expect(html).toContain("Demo Co");
    expect(html).toContain("Hi Ada,");
    expect(html).toContain("$125.00");
  });
  it("formats invoice minor units in the invoice currency", () => {
    expect(buildDunningEmail({ ...base, currency: "jpy", amountDueCents: 12500 }).subject).toContain("¥12,500");
    expect(buildDunningEmail({ ...base, currency: "eur" }).subject).toContain("€125.00");
  });

  it("strips dangerous invoice and unsubscribe URL schemes", () => {
    const { html } = buildDunningEmail({
      ...base,
      hostedUrl: "javascript:alert(1)",
      unsubscribeUrl: "data:text/html,<script>alert(1)</script>",
    });
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:text/html");
  });

  it("removes CRLF from subject fields", () => {
    const { subject } = buildDunningEmail({
      ...base,
      brandName: "Demo Co\r\nBcc: victim@example.com",
      invoiceRef: "#0001\nX-Injected: yes",
      tone: "friendly",
    });
    expect(subject).not.toContain("\r");
    expect(subject).not.toContain("\n");
  });

  it("renders the same neutral retry instruction in HTML and plain text", () => {
    const { subject, html, text } = buildDunningEmail({ ...base, action: "wait_retry", tone: "final", instruction: "include_po" });
    expect(subject).not.toMatch(/past due/i);
    for (const body of [html, text]) {
      expect(body).toContain("A payment retry is scheduled");
      expect(body).toContain("purchase order number");
      expect(body).not.toMatch(/pause work|escalate|retry your payment/i);
    }
  });

  it("uses an authentication CTA only with a usable Stripe invoice link", () => {
    expect(buildDunningEmail({ ...base, action: "authenticate" }).text).toContain("Complete payment authentication");
    const { html, text } = buildDunningEmail({ ...base, action: "authenticate", hostedUrl: "https://invoice.stripe.com.example.com/i/test" });
    expect(html).not.toContain("stripe.com.example.com");
    expect(text).toContain("Contact the billing team");
    expect(buildDunningEmail({ ...base, action: "authenticate", now: new Date("2026-03-01") }).text)
      .toContain("Contact the billing team");
  });
});
