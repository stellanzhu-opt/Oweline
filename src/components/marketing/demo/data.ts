export type DemoScenario = "triage" | "cadence" | "approval";
export type FailureCategory = "soft" | "expired" | "hard" | "invoice_unpaid";

export type DemoInvoice = {
  id: string;
  customer: string;
  email: string;
  amountCents: number;
  declineCode: string;
  category: FailureCategory;
  aging: string;
  suggestedAction: string;
};

export const DEMO_INVOICES: DemoInvoice[] = [
  {
    id: "inv_acme",
    customer: "Acme Systems",
    email: "finance@acme.example",
    amountCents: 840000,
    declineCode: "insufficient_funds",
    category: "soft",
    aging: "8 days",
    suggestedAction: "Retry in 3 days, then send a payment link.",
  },
  {
    id: "inv_northstar",
    customer: "Northstar Labs",
    email: "billing@northstar.example",
    amountCents: 320000,
    declineCode: "expired_card",
    category: "expired",
    aging: "14 days",
    suggestedAction: "Send a short card-update request today.",
  },
  {
    id: "inv_vertex",
    customer: "Vertex Studio",
    email: "ops@vertex.example",
    amountCents: 1260000,
    declineCode: "do_not_honor",
    category: "hard",
    aging: "31 days",
    suggestedAction: "Do not retry blindly. Ask for a new payment method.",
  },
  {
    id: "inv_lumen",
    customer: "Lumen Works",
    email: "accounts@lumen.example",
    amountCents: 625000,
    declineCode: "invoice_payment_failed",
    category: "invoice_unpaid",
    aging: "21 days",
    suggestedAction: "Send the hosted invoice with a firm but neutral reminder.",
  },
];

export const CADENCES: Record<FailureCategory, { day: string; title: string; body: string }[]> = {
  soft: [
    { day: "Day 0", title: "Retry + friendly note", body: "We will retry the payment automatically. No action is needed yet unless the card details have changed." },
    { day: "Day 3", title: "Second retry", body: "Stripe will try the payment again. We are keeping the invoice open to avoid interrupting service." },
    { day: "Day 7", title: "Payment link", body: "If the card is still failing, here is a secure link to settle invoice {invoice}." },
    { day: "Day 14", title: "Human review", body: "A teammate reviews the account before any firmer follow-up is sent." },
  ],
  expired: [
    { day: "Day 0", title: "Card update request", body: "The card on file has expired. Updating it now will keep the next invoice on schedule." },
    { day: "Day 3", title: "Short reminder", body: "Quick reminder: invoice {invoice} is waiting on an updated card." },
    { day: "Day 7", title: "Billing contact CC", body: "We are copying your billing contact so this does not block the account." },
    { day: "Day 14", title: "Final card request", body: "Please update the payment method or reply if another billing route is preferred." },
  ],
  hard: [
    { day: "Day 0", title: "No automatic retry", body: "This decline should not be retried automatically. We will ask for a new payment method." },
    { day: "Day 3", title: "Payment method request", body: "The bank declined this attempt. Please use a different card or contact us to arrange payment." },
    { day: "Day 7", title: "Finance follow-up", body: "A finance teammate will review the account and coordinate the next step." },
    { day: "Day 14", title: "Approval required", body: "Any additional follow-up requires approval because hard declines can indicate account risk." },
  ],
  invoice_unpaid: [
    { day: "Day 0", title: "Hosted invoice reminder", body: "Invoice {invoice} is past due. The secure payment link is included below." },
    { day: "Day 7", title: "Friendly reminder", body: "We have not received payment for invoice {invoice}. Please let us know if there is an issue." },
    { day: "Day 14", title: "Billing contact", body: "We are following up with your billing contact and have attached the invoice again." },
    { day: "Day 30", title: "Final notice", body: "This is a final reminder before the account is escalated for manual review." },
  ],
};

export const DEMO_COPY = {
  en: {
    title: "Recovery workspace",
    demoData: "DEMO DATA",
    sidebar: ["Overview", "Invoices", "Approvals", "Rules", "Outbox", "Settings"],
    plan: "Trial · 9 days left",
    customer: "Customer",
    amount: "Amount",
    reason: "Failure reason",
    aging: "Aging",
    action: "Action",
    view: "View",
    selected: "Selected failure",
    code: "Original decline code",
    classified: "Classified as",
    suggested: "Suggested action",
    preview: "Preview follow-up",
    cadence: "Follow-up cadence",
    tone: "Tone",
    tones: ["Friendly", "Neutral", "Firm"],
    emailPreview: "Email preview",
    subject: "Subject",
    send: "Approve & send",
    queue: "Approval queue",
    attribution: "Sample payments · Legacy",
    stripeAuto: "No follow-up observed",
    ourFlow: "Follow-up observed",
    recovered: "Recovered this month",
    awaiting: "Awaiting approval",
    approve: "Approve",
    skip: "Skip",
    sent: "Sent",
    skipped: "Skipped",
    noMessage: "Skipped — no message sent",
    queued: "Follow-up queued to {email}",
    switchCadence: "Cadence opened for {customer}",
  },
  zh: {
    title: "回款工作台",
    demoData: "演示数据",
    sidebar: ["总览", "发票", "审批", "规则", "发件箱", "设置"],
    plan: "试用 · 剩余 9 天",
    customer: "客户",
    amount: "金额",
    reason: "失败原因",
    aging: "账龄",
    action: "操作",
    view: "查看",
    selected: "选中的失败记录",
    code: "原始拒付码",
    classified: "分类结果",
    suggested: "建议动作",
    preview: "预览跟进",
    cadence: "跟进节奏",
    tone: "语气",
    tones: ["友好", "中性", "坚定"],
    emailPreview: "邮件预览",
    subject: "主题",
    send: "批准并发送",
    queue: "审批队列",
    attribution: "示例回款 · 历史推断",
    stripeAuto: "未观察到跟进",
    ourFlow: "观察到跟进",
    recovered: "本月已挽回",
    awaiting: "等待审批",
    approve: "批准",
    skip: "跳过",
    sent: "已发送",
    skipped: "已跳过",
    noMessage: "已跳过——未发送任何消息",
    queued: "跟进已加入队列，发送至 {email}",
    switchCadence: "已为 {customer} 打开催收节奏",
  },
} as const;
