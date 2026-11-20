import { formatMoney } from "@/lib/utils";

export type Tone = "friendly" | "firm" | "final";

export interface DunningEmailInput {
  brandName: string;
  customerName: string | null;
  invoiceRef: string;
  amountDueCents: number;
  currency?: string;
  dueDate: Date;
  hostedUrl: string | null;
  tone: Tone;
  category: string;
  unsubscribeUrl: string;
}

/** Escape user-controlled values before HTML interpolation (XSS/injection guard). */
export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const TONE_OPENING: Record<Tone, string> = {
  friendly: "Just a quick, friendly nudge about an open invoice.",
  firm: "Our records show this invoice is now past due and needs attention.",
  final: "This is a final reminder before we pause work and escalate this invoice internally.",
};

function safeHttpsOrLocalLink(value: string | null, appUrl = process.env.NEXT_PUBLIC_APP_URL): string {
  if (!value) return "#";
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return escapeHtml(url.toString());
    if (url.protocol === "http:" && appUrl) {
      const app = new URL(appUrl);
      if (app.protocol === "http:" && url.origin === app.origin) return escapeHtml(url.toString());
    }
  } catch {
    // Invalid or relative URLs are not allowed in outbound email.
  }
  return "#";
}

/** Category-aware call to action: what we ask for depends on WHY payment failed. */
function ctaForCategory(category: string, tone: Tone): string {
  switch (category) {
    case "expired":
      return "Update your payment method";
    case "hard":
      return "Update payment details";
    case "soft":
      return tone === "final" ? "View & pay invoice" : "Retry your payment";
    default:
      return "View & pay invoice";
  }
}
export function buildDunningEmail(input: DunningEmailInput): { subject: string; html: string } {
  const amount = formatMoney(input.amountDueCents, input.currency);
  const due = input.dueDate.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const safeBrandForSubject = input.brandName.replace(/[\r\n]+/g, " ").trim().slice(0, 80) || "your billing team";
  const invoiceRef = input.invoiceRef.replace(/[\r\n]+/g, " ").trim().slice(0, 120);
  // Plain-text subject keeps raw values; HTML body gets escaped ones.
  const subject =
    input.tone === "final"
      ? `Final reminder: Invoice ${invoiceRef} (${amount}) is past due`
      : `Reminder: Invoice ${invoiceRef} (${amount}) ${input.tone === "firm" ? "is past due" : "from " + safeBrandForSubject}`;

  const brand = escapeHtml(input.brandName);
  const name = escapeHtml(input.customerName ?? "there");
  const ref = escapeHtml(invoiceRef);
  const category = escapeHtml(input.category.replace("_", " "));
  const link = safeHttpsOrLocalLink(input.hostedUrl);
  const unsubscribeLink = safeHttpsOrLocalLink(input.unsubscribeUrl);

  const html = `
<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#111;background:#ffffff;padding:24px;border-radius:12px">
  <h2 style="margin:0 0 12px">${brand}</h2>
  <p>Hi ${name},</p>
  <p>${input.category === "hard" ? "We were unable to process your saved payment method and want to make sure this is easy to fix." : TONE_OPENING[input.tone]}</p>
  <table style="width:100%;border-collapse:collapse;margin:16px 0">
    <tr><td style="padding:6px 0;color:#555">Invoice</td><td style="text-align:right">${ref}</td></tr>
    <tr><td style="padding:6px 0;color:#555">Amount due</td><td style="text-align:right"><strong>${amount}</strong></td></tr>
    <tr><td style="padding:6px 0;color:#555">Due date</td><td style="text-align:right">${due}</td></tr>
    <tr><td style="padding:6px 0;color:#555">Category</td><td style="text-align:right">${category}</td></tr>
  </table>
  <p style="margin:20px 0">
    <a href="${link}" style="background:#4f46e5;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block">${ctaForCategory(input.category, input.tone)}</a>
  </p>
  <p style="color:#555;font-size:13px">If you have already paid or arranged payment, please disregard this message — or reply directly and it will reach ${brand} immediately.</p>
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0" />
  <p style="color:#6b7280;font-size:12px">This reminder was sent on behalf of ${brand} via Oweline.
  <a href="${unsubscribeLink}" style="color:#6b7280">Unsubscribe from payment reminders</a>.</p>
</div>`.trim();

  return { subject, html };
}
