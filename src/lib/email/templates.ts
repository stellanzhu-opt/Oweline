import { formatMoney } from "@/lib/utils";

export type Tone = "friendly" | "firm" | "final";
export const DUNNING_TEMPLATE_VERSION = 3;
export type DunningAction = "pay_invoice" | "view_invoice" | "wait_retry" | "authenticate" | "update_payment_method" | "manual_review";
export type DunningInstruction = "contact_billing" | "include_po" | "verify_invoice";

export const DUNNING_INSTRUCTIONS = {
  contact_billing: "Please contact the billing team if you need help with this invoice.",
  include_po: "Please include your purchase order number if you reply about this invoice.",
  verify_invoice: "Please review the invoice details and contact the billing team if anything needs correcting.",
} as const satisfies Record<DunningInstruction, string>;

const ACTION_LABELS: Record<DunningAction, string> = {
  pay_invoice: "View invoice and payment options",
  view_invoice: "View invoice details",
  wait_retry: "View invoice status",
  authenticate: "Complete payment authentication",
  update_payment_method: "Review payment options",
  manual_review: "Review invoice details",
};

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
  action?: DunningAction;
  instruction?: DunningInstruction | null;
  manual?: boolean;
  now?: Date;
  hostedUrlExpiresAt?: Date | null;
  verifiedRecoveryLink?: { kind: "hosted_invoice" | "portal" | "billing"; url: string } | null;
  locale?: "en" | "zh";
  closingNote?: string;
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
  friendly: "This is a friendly reminder about an open invoice.",
  firm: "Please review this open invoice.",
  final: "Please review the outstanding balance on this invoice.",
};

function safeHttpsOrLocalLink(value: string, appUrl = process.env.NEXT_PUBLIC_APP_URL): string | null {
  try {
    const url = new URL(value);
    if (url.username || url.password) return null;
    if (url.protocol === "https:") return url.toString();
    if (url.protocol === "http:" && appUrl) {
      const app = new URL(appUrl);
      if (app.protocol === "http:" && url.origin === app.origin) return url.toString();
    }
  } catch {
    // Invalid or relative URLs are not allowed in outbound email.
  }
  return null;
}

export function usableStripeHostedUrl(
  input: Pick<DunningEmailInput, "hostedUrl" | "dueDate" | "now" | "hostedUrlExpiresAt">,
): string | null {
  if (!input.hostedUrl) return null;
  // A recent authenticated Stripe retrieval can supply a fresher known validity limit.
  // Otherwise use a conservative window based on the stored invoice due date.
  const expiresAt = input.hostedUrlExpiresAt?.getTime() ?? input.dueDate.getTime() + 30 * 86_400_000;
  if (!(expiresAt > (input.now ?? new Date()).getTime())) return null;
  try {
    const url = new URL(input.hostedUrl);
    return url.origin === "https://invoice.stripe.com" && !url.username && !url.password
      && url.pathname.startsWith("/i/") && url.pathname.length > 3 ? url.toString() : null;
  } catch {
    return null;
  }
}

function defaultAction(category: string): DunningAction {
  switch (category) {
    case "expired":
    case "hard":
      return "update_payment_method";
    case "soft":
      return "view_invoice";
    case "invoice_unpaid":
      return "pay_invoice";
    default:
      return "manual_review";
  }
}

export function buildDunningEmail(input: DunningEmailInput): { subject: string; html: string; text: string } {
  const zh = input.locale === "zh";
  const amount = formatMoney(input.amountDueCents, input.currency);
  const now = input.now ?? new Date();
  const due = input.dueDate.toLocaleDateString(zh ? "zh-CN" : "en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const safeBrandForSubject = input.brandName.replace(/[\r\n]+/g, " ").trim().slice(0, 80) || "your billing team";
  const invoiceRef = input.invoiceRef.replace(/[\r\n]+/g, " ").trim().slice(0, 120);
  const overdue = input.dueDate.toISOString().slice(0, 10) < now.toISOString().slice(0, 10);
  const subject = zh ? `${safeBrandForSubject} · 发票 ${invoiceRef}（${amount}）` :
    `Reminder: Invoice ${invoiceRef} (${amount}) ${input.tone !== "friendly" && overdue ? "is past due" : "from " + safeBrandForSubject}`;
  const action = input.action ?? defaultAction(input.category);
  const verified = input.verifiedRecoveryLink;
  const link = verified ? safeHttpsOrLocalLink(verified.url) : usableStripeHostedUrl({ ...input, now });
  const unsubscribeLink = safeHttpsOrLocalLink(input.unsubscribeUrl);
  const opening = action === "wait_retry"
    ? zh ? "系统已安排再次尝试付款。操作前可先查看发票状态。" : "A payment retry is scheduled. You can check the invoice status before taking any action."
    : zh ? { friendly: "提醒您查看这张未结清的发票。", firm: "请查阅这张未结清的发票。", final: "请查看发票未付余额。" }[input.tone] : TONE_OPENING[input.tone];
  const instruction = input.instruction ? (zh ? {
    contact_billing: "如需协助，请联系财务团队。",
    include_po: "回复此发票时请注明采购订单号。",
    verify_invoice: "请核对发票明细。如有需要更正之处，请联系财务团队。",
  } : DUNNING_INSTRUCTIONS)[input.instruction] : undefined;
  const actionLabel = link
    ? verified && verified.kind !== "hosted_invoice" ? (zh ? "打开账单设置" : "Open billing settings")
      : (zh ? { pay_invoice: "查看发票与付款选项", view_invoice: "查看发票明细", wait_retry: "查看发票状态",
        authenticate: "完成付款身份验证", update_payment_method: "查看付款选项", manual_review: "查看发票明细" }[action] : ACTION_LABELS[action])
    : zh ? "请直接回复此邮件以联系财务团队。" : "Contact the billing team by replying to this message.";
  const greeting = zh ? `${input.customerName ?? "客户"}，您好：` : `Hi ${input.customerName ?? "there"},`;
  const closing = zh ? "如果您已付款或安排付款，请忽略这封提醒。" : "If you have already paid or arranged payment, you can disregard this reminder.";
  const footer = zh ? `本提醒由 ${input.brandName} 发出。` : input.manual
    ? `This reminder is from ${input.brandName}.`
    : `This reminder was sent on behalf of ${input.brandName} via Oweline.`;
  const invoiceLabel = zh ? "发票" : "Invoice";
  const amountLabel = zh ? "未付金额" : "Amount due";
  const dueLabel = zh ? "到期日" : "Due date";
  const unsubscribeLabel = zh ? "取消订阅付款提醒" : "Unsubscribe from payment reminders";
  const unsubscribeFallback = zh ? "回复此邮件以停止接收付款提醒。" : "Reply to stop receiving payment reminders.";

  const html = `
<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#111;background:#ffffff;padding:24px;border-radius:12px">
  <h2 style="margin:0 0 12px">${escapeHtml(input.brandName)}</h2>
  <p>${escapeHtml(greeting)}</p>
  <p>${escapeHtml(opening)}</p>
  <table style="width:100%;border-collapse:collapse;margin:16px 0">
    <tr><td style="padding:6px 0;color:#555">${invoiceLabel}</td><td style="text-align:right">${escapeHtml(invoiceRef)}</td></tr>
    <tr><td style="padding:6px 0;color:#555">${amountLabel}</td><td style="text-align:right"><strong>${amount}</strong></td></tr>
    <tr><td style="padding:6px 0;color:#555">${dueLabel}</td><td style="text-align:right">${due}</td></tr>
  </table>
  <p style="margin:20px 0">${link ? `<a href="${escapeHtml(link)}" style="background:#4f46e5;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block">${escapeHtml(actionLabel)}</a>` : escapeHtml(actionLabel)}</p>
  ${instruction ? `<p>${escapeHtml(instruction)}</p>` : ""}
  <p style="color:#555;font-size:13px">${escapeHtml(closing)}</p>${input.closingNote ? `\n  <p>${escapeHtml(input.closingNote)}</p>` : ""}
  <hr style="border:none;border-top:1px solid #eee;margin:24px 0" />
  <p style="color:#6b7280;font-size:12px">${escapeHtml(footer)}
  ${unsubscribeLink ? `<a href="${escapeHtml(unsubscribeLink)}" style="color:#6b7280">${unsubscribeLabel}</a>.` : unsubscribeFallback}</p>
</div>`.trim();

  const text = [
    input.brandName, greeting, opening,
    `${invoiceLabel}: ${invoiceRef}\n${amountLabel}: ${amount}\n${dueLabel}: ${due}`,
    link ? `${actionLabel}: ${link}` : actionLabel,
    instruction, closing, input.closingNote,
    `${footer}\n${unsubscribeLink ? `${unsubscribeLabel}: ${unsubscribeLink}` : unsubscribeFallback}`,
  ].filter(Boolean).join("\n\n");
  return { subject, html, text };
}
