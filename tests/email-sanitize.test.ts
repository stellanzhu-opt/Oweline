import { describe, expect, it } from "vitest";
import { sanitizeEmailPreview } from "@/lib/email/sanitize";

describe("outbox email preview sanitizer", () => {
  it("removes scripts, event handlers and remote CSS fetches", () => {
    const html = sanitizeEmailPreview(`
      <div onclick="alert(1)" style="background:url(https://attacker.test/pixel);color:#111">
        Invoice
        <script>alert(1)</script>
        <a href="javascript:alert(1)">Pay</a>
      </div>
    `);
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onclick");
    expect(html).not.toContain("url(");
    expect(html).not.toContain("javascript:");
  });

  it("retains safe invoice styling and hardens links", () => {
    const html = sanitizeEmailPreview('<p style="color:#111111;padding:12px"><a href="https://invoice.stripe.com/i/test">Pay</a></p>');
    expect(html).toContain("color:#111111");
    expect(html).toContain('href="https://invoice.stripe.com/i/test"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
  });
});
