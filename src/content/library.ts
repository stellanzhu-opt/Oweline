import type { Lang } from "@/i18n";

type Section = { heading: string; paragraphs: string[] };
type Playbook = { slug: string; category: string; title: string; summary: string; minutes: number; date: string; sections: Section[] };
type Changelog = { version: string; date: string; title: string; summary: string; sections: Section[] };

export { docs } from "./docs";


export const playbooks: Record<Lang, Playbook[]> = {
  en: [
    { slug: "insufficient-funds-30-day-playbook", category: "Decline codes", title: "The 30-day playbook for insufficient_funds", summary: "A practical cadence that gives the customer room to fix the issue without letting the invoice disappear.", minutes: 7, date: "2026-10-12", sections: [
      { heading: "Do not start with a threat", paragraphs: ["Insufficient funds is often temporary. Start with a retry window and a short, neutral note. Escalate only when the aging and response pattern justify it."] },
      { heading: "The sequence", paragraphs: ["Day 0: let Stripe retry. Day 3: second retry plus a payment-link reminder. Day 7: human review. Day 14: firmer request. Day 30: final notice or call list."] },
      { heading: "Measure the right thing", paragraphs: ["Track recovery after the second retry separately from recovery after an email. Without that split, you cannot tell whether more messaging is helping or simply adding noise."] },
    ] },
    { slug: "expired-card-timing", category: "Cadence", title: "Expired cards: why Day 0 beats Day 14", summary: "Card update requests are operational, not emotional. Send them early and make the action obvious.", minutes: 5, date: "2026-10-09", sections: [
      { heading: "Remove ambiguity", paragraphs: ["The customer usually needs one link and one sentence. A long collection email makes a simple card update feel like a dispute."] },
      { heading: "Escalate only after silence", paragraphs: ["If the first two card-update requests receive no response, copy the billing contact or move the account to manual review."] },
    ] },
    { slug: "hard-declines-no-blind-retry", category: "Stripe", title: "Hard declines: when not to retry", summary: "do_not_honor and stolen_card require a new payment method, not a hopeful retry loop.", minutes: 6, date: "2026-10-05", sections: [
      { heading: "Protect the relationship", paragraphs: ["A hard decline can indicate a bank-side block. Repeated attempts create friction and may look fraudulent. Ask for a new method and document the interaction."] },
      { heading: "Approval threshold", paragraphs: ["Keep hard-decline messaging under manual approval until the team has a consistent playbook and evidence that the copy is effective."] },
    ] },
    { slug: "attribution-stripe-vs-follow-up", category: "Stripe", title: "Read Stripe payments alongside follow-up evidence", summary: "Tell native Stripe records, observed follow-ups and verified external payments apart.", minutes: 5, date: "2026-09-28", sections: [
      { heading: "Record the payment first", paragraphs: ["Use itemized payment records, with a timestamp, invoice reference, amount and currency. A partial payment can settle some of an invoice while leaving a balance open."] },
      { heading: "Identify the source and the observed actions", paragraphs: ["Stripe can retry eligible payments automatically. Keep verified external payments separate. If the team contacted the customer before payment, record that observation and the evidence. The sequence alone does not prove what caused payment."] },
      { heading: "Review what is incomplete", paragraphs: ["When evidence is missing, keep the outcome unattributed. The older 14-day grouping records the presence or absence of an observed follow-up. Use the itemized ledger where available."] },
    ] },
    { slug: "b2b-collection-email-red-lines", category: "Compliance", title: "Five red lines for B2B collection email", summary: "Keep urgency high and legal risk low.", minutes: 6, date: "2026-09-21", sections: [
      { heading: "Clarity beats pressure", paragraphs: ["State the invoice, amount, due date and requested action. Avoid threats, invented deadlines and public exposure."] },
      { heading: "Always provide a route out", paragraphs: ["Use a working unsubscribe route for non-transactional follow-ups, identify the sender and honor suppression immediately."] },
    ] },
    { slug: "telegram-alerts-for-large-failures", category: "Channels", title: "Telegram alerts for large failures", summary: "When internal notification is more valuable than another customer email.", minutes: 4, date: "2026-09-15", sections: [
      { heading: "Alert the team, not the customer", paragraphs: ["A high-value hard decline may need a call before another email. Send an internal alert with amount, customer, failure code and owner."] },
      { heading: "Avoid alert fatigue", paragraphs: ["Set a materiality threshold and aggregate lower-value events. A channel that fires for everything becomes invisible."] },
    ] },
  ],
  zh: [
    { slug: "insufficient-funds-30-day-playbook", category: "拒付分类", title: "insufficient_funds 的 30 天回款剧本", summary: "给客户修复问题的空间，同时避免发票被长期忽略。", minutes: 7, date: "2026-10-12", sections: [
      { heading: "不要从威胁开始", paragraphs: ["余额不足通常是暂时问题。先保留重试窗口，再发送简短中性的提醒。只有账龄和响应模式支持时才升级。"] },
      { heading: "具体节奏", paragraphs: ["Day 0 让 Stripe 重试；Day 3 第二次重试并附支付链接；Day 7 人工审核；Day 14 更明确的请求；Day 30 最终通知或进入电话清单。"] },
      { heading: "度量正确的结果", paragraphs: ["把第二次重试后的回款与邮件后的回款分开统计。否则无法判断更多消息是在帮助回款，还是只是增加噪音。"] },
    ] },
    { slug: "expired-card-timing", category: "催收节奏", title: "过期卡：为什么 Day 0 比 Day 14 更有效", summary: "更新卡片是操作问题，不需要情绪施压。尽早发送，并把动作做得足够清楚。", minutes: 5, date: "2026-10-09", sections: [
      { heading: "消除歧义", paragraphs: ["客户通常只需要一个链接和一句话。冗长的催收邮件会让简单换卡变成一场争议。"] },
      { heading: "沉默后才升级", paragraphs: ["前两次换卡请求没有响应时，再抄送账单联系人，或将账户转入人工审核。"] },
    ] },
    { slug: "hard-declines-no-blind-retry", category: "Stripe", title: "硬拒付：什么时候不该重试", summary: "do_not_honor 与 stolen_card 需要新支付方式，而不是反复重试。", minutes: 6, date: "2026-10-05", sections: [
      { heading: "保护客户关系", paragraphs: ["硬拒付可能是银行侧拦截。重复尝试会增加摩擦，还可能被视为欺诈。应请求新支付方式并记录沟通过程。"] },
      { heading: "审批阈值", paragraphs: ["在团队形成一致剧本并证明文案有效之前，硬拒付消息应继续保持人工审批。"] },
    ] },
    { slug: "attribution-stripe-vs-follow-up", category: "Stripe", title: "结合跟进证据解读 Stripe 付款", summary: "分辨 Stripe 付款、观察到的跟进和已核实的外部付款。", minutes: 5, date: "2026-09-28", sections: [
      { heading: "先记录实际付款", paragraphs: ["逐笔核对时间、发票参考号、金额和币种。部分付款只结清部分金额，发票可能还有剩余余额。"] },
      { heading: "区分付款来源和观察到的操作", paragraphs: ["Stripe 可以自动重试符合条件的付款。将已核实的外部付款单独记录。如果团队曾在付款前联系客户，请保留观察和证据。时间次序本身不能说明付款原因。"] },
      { heading: "明确证据缺口", paragraphs: ["证据缺失时保留未归因状态。旧的 14 天分组只记录是否观察到跟进。可用时优先使用逐笔台账。"] },
    ] },
    { slug: "b2b-collection-email-red-lines", category: "合规", title: "B2B 催收邮件的五条红线", summary: "保持紧迫感，同时控制法律与关系风险。", minutes: 6, date: "2026-09-21", sections: [
      { heading: "清晰胜于施压", paragraphs: ["写清发票、金额、到期日和需要客户执行的动作。避免威胁、虚构截止日期和公开曝光。"] },
      { heading: "始终保留退出路径", paragraphs: ["非交易性跟进必须提供有效退订方式，标明发送方，并立即执行抑制列表。"] },
    ] },
    { slug: "telegram-alerts-for-large-failures", category: "触达通道", title: "用 Telegram 提醒大额失败", summary: "内部提醒有时比再发一封客户邮件更有价值。", minutes: 4, date: "2026-09-15", sections: [
      { heading: "提醒团队，而不是客户", paragraphs: ["高价值硬拒付可能需要先打电话，而不是继续发邮件。内部提醒应包含金额、客户、失败码和负责人。"] },
      { heading: "避免告警疲劳", paragraphs: ["设置金额阈值并聚合低价值事件。如果所有事情都提醒，这个通道最终会被忽略。"] },
    ] },
  ],
};

export const changelog: Record<Lang, Changelog[]> = {
  en: [
    { version: "v1.2.0", date: "2026-10-20", title: "Pricing clarity, tenant isolation and recovery controls", summary: "A hardening release focused on safe multi-tenant operation and a more honest commercial experience.", sections: [
      { heading: "Reliability", paragraphs: ["Fixed organization scoping across dashboards, rules, approvals and outbox. Added demo plan recovery for existing local databases and pause-resume behavior for dunning events."] },
      { heading: "Product", paragraphs: ["Added Telegram notification targets, richer plan comparison and a public health-check flow. Live paths now handle customer-less invoices and subscription portal lookup more defensively."] },
    ] },
    { version: "v1.1.0", date: "2026-10-10", title: "Approval-first workflows and Telegram alerts", summary: "Introduced the trust-building controls that define the current recovery workflow.", sections: [
      { heading: "Approvals", paragraphs: ["Added batch approval by tone, skip and hold actions, per-category gradual delegation, and send-time pause checks."] },
      { heading: "Channels", paragraphs: ["Added internal Telegram notification infrastructure while keeping email as the customer-facing channel."] },
    ] },
    { version: "v1.0.0", date: "2026-09-26", title: "Initial local review build", summary: "The first end-to-end Stripe recovery workflow with mock and live provider boundaries.", sections: [
      { heading: "Core workflow", paragraphs: ["Stripe sync, failure classification, dunning rules, approval queue, outbox, invoice export and shareable health-check reports."] },
    ] },
  ],
  zh: [
    { version: "v1.2.0", date: "2026-10-20", title: "定价透明度、租户隔离与回款控制", summary: "一次聚焦多租户安全与商业化表达可信度的加固版本。", sections: [
      { heading: "可靠性", paragraphs: ["修复后台、规则、审批与发件箱的组织作用域；补充演示账号套餐自愈和催收事件暂停恢复。"] },
      { heading: "产品", paragraphs: ["新增 Telegram 通知目标、更完整的套餐对比和公开健康检查流程。真实路径更稳妥地处理无客户发票与订阅门户查询。"] },
    ] },
    { version: "v1.1.0", date: "2026-10-10", title: "审批优先流程与 Telegram 提醒", summary: "引入定义当前回款工作流的信任控制机制。", sections: [
      { heading: "审批", paragraphs: ["新增按语气批量审批、跳过与暂缓、分类渐进授权以及发送时暂停检查。"] },
      { heading: "通道", paragraphs: ["新增内部 Telegram 通知基础设施，同时保留邮件作为客户触达主通道。"] },
    ] },
    { version: "v1.0.0", date: "2026-09-26", title: "首个本地审核版本", summary: "首个包含 mock/live provider 边界的端到端 Stripe 回款流程。", sections: [
      { heading: "核心流程", paragraphs: ["Stripe 同步、失败分类、催收规则、审批队列、发件箱、发票导出和可分享健康检查报告。"] },
    ] },
  ],
};

export const INTERGRATIONS_COPY = {
  en: {
    badge: "Integrations",
    title: "Connect Oweline to your finance stack",
    description: "Sync Stripe read-only. Configure internal notifications separately from customer email.",
    cta: "Connect Stripe",
    docs: "Read the docs",
    statusLive: "Available",
    statusMock: "Available in local mode",
    statusRoadmap: "Roadmap",
    cards: [
      { name: "Stripe", description: "Invoices, customers, payment failures, Connect OAuth and signed webhooks.", status: "Available" },
      { name: "Resend", description: "Supports authentication email. Customer receivables reminders through Resend are unavailable.", status: "Authentication email" },
      { name: "Telegram", description: "Internal alerts for eligible workspaces with a configured bot and chat.", status: "Configuration required" },
      { name: "WhatsApp Business", description: "Customer-facing recovery messages through approved templates.", status: "Roadmap" },
      { name: "Slack", description: "Internal alerts for eligible plans with a configured Slack webhook.", status: "Configuration required" },
      { name: "Gmail / Microsoft 365", description: "Eligible workspaces can connect a sending mailbox. Production use depends on verified identity and channel policy.", status: "Approval required" },
      { name: "SMTP / BYO ESP", description: "Supported transports depend on the workspace's tier, provider and approved sending purpose.", status: "Limited access" },
      { name: "API", description: "Programmatic access for custom reporting and workflow integration.", status: "Roadmap" },
    ],
    securityTitle: "What every ingestion path must preserve",
    security: ["Stripe signature verification before parsing event data.", "event.id idempotency inside a transaction.", "event.account routing to the correct organization connection.", "No cross-tenant dashboard or action path."],
    codeTitle: "Webhook skeleton",
    code: "const raw = await request.text();\nconst event = stripe.webhooks.constructEvent(raw, sig, secret);\nawait withEventIdempotency(event.id, () => routeToOrg(event.account, event));",
  },
  zh: {
    badge: "集成",
    title: "把 Oweline 接入你的财务工具栈",
    description: "只读同步 Stripe。内部通知与客户邮件分别配置。",
    cta: "连接 Stripe",
    docs: "阅读文档",
    statusLive: "可用",
    statusMock: "本地模式可用",
    statusRoadmap: "路线图",
    cards: [
      { name: "Stripe", description: "发票、客户、失败付款、Connect OAuth 与签名 Webhook。", status: "可用" },
      { name: "Resend", description: "支持认证邮件。通过 Resend 发送客户应收提醒暂未开放。", status: "认证邮件" },
      { name: "Telegram", description: "符合条件的工作区配置机器人和会话后可接收内部提醒。", status: "须配置" },
      { name: "WhatsApp Business", description: "通过已审核模板向客户发送回款消息。", status: "路线图" },
      { name: "Slack", description: "符合条件的套餐配置 Slack Webhook 后可接收内部提醒。", status: "须配置" },
      { name: "Gmail / Microsoft 365", description: "符合条件的工作区可连接发信邮箱。真实发送需验证发件身份并满足通道政策。", status: "须审批" },
      { name: "SMTP / BYO ESP", description: "可用传输方式取决于套餐、供应商和已经获批的发送用途。", status: "有限开放" },
      { name: "API", description: "用于自定义报表与工作流集成的程序化访问。", status: "路线图" },
    ],
    securityTitle: "每条数据入口都必须满足",
    security: ["解析事件数据前验证 Stripe 签名。", "在事务内对 event.id 做幂等处理。", "通过 event.account 路由到正确组织连接。", "不存在跨租户的后台或操作路径。"],
    codeTitle: "Webhook 骨架",
    code: "const raw = await request.text();\nconst event = stripe.webhooks.constructEvent(raw, sig, secret);\nawait withEventIdempotency(event.id, () => routeToOrg(event.account, event));",
  },
} as const;
